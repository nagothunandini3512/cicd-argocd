import json
import time
from xml.sax.saxutils import escape as xml_escape
from typing import Any, Dict, List, Optional
from urllib.parse import quote

import httpx
from fastapi import HTTPException, status

from app.config import get_settings
from app.services.instance_resolver import ResolvedJenkinsClientConfig

settings = get_settings()


class JenkinsClient:
    def __init__(self, cfg: ResolvedJenkinsClientConfig):
        self.cfg = cfg
        self.base_url = cfg.service_url.rstrip("/")
        self.auth = (cfg.username, cfg.api_token)

    def _get_crumb_headers(self, client: httpx.Client) -> Dict[str, str]:
        try:
            resp = client.get(f"{self.base_url}/crumbIssuer/api/json", auth=self.auth)
            if resp.status_code == 200:
                data = resp.json()
                field = data.get("crumbRequestField")
                crumb = data.get("crumb")
                if field and crumb:
                    return {field: crumb}
        except Exception:
            pass
        return {}

    def _raise_error(self, resp: httpx.Response, action: str) -> None:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=f"Jenkins API failure during {action} (HTTP {resp.status_code}): {resp.text[:300]}",
        )

    def ping(self) -> str:
        with httpx.Client(timeout=settings.EXTERNAL_API_TIMEOUT_SECONDS) as client:
            resp = client.get(f"{self.base_url}/api/json", auth=self.auth)
            if resp.status_code >= 400:
                self._raise_error(resp, "ping")
            return resp.headers.get("x-jenkins") or "reachable"

    def ensure_username_password_credential(
        self,
        credential_id: str,
        username: str,
        secret: str,
        description: str = "",
    ) -> None:
        payload = {
            "": "0",
            "credentials": {
                "scope": "GLOBAL",
                "id": credential_id,
                "username": username,
                "password": secret,
                "description": description or f"Managed credential {credential_id}",
                "$class": "com.cloudbees.plugins.credentials.impl.UsernamePasswordCredentialsImpl",
            },
        }
        with httpx.Client(timeout=settings.EXTERNAL_API_TIMEOUT_SECONDS) as client:
            crumbs = self._get_crumb_headers(client)
            check = client.get(
                f"{self.base_url}/credentials/store/system/domain/_/credential/{quote(credential_id, safe='')}/api/json",
                auth=self.auth,
            )
            if check.status_code == 200:
                upd = client.post(
                    f"{self.base_url}/credentials/store/system/domain/_/credential/{quote(credential_id, safe='')}/config.xml",
                    auth=self.auth,
                    headers={**crumbs, "Content-Type": "application/xml"},
                    content=f"""<com.cloudbees.plugins.credentials.impl.UsernamePasswordCredentialsImpl>
  <scope>GLOBAL</scope>
  <id>{xml_escape(credential_id)}</id>
  <description>{xml_escape(description)}</description>
  <username>{xml_escape(username)}</username>
  <password>{xml_escape(secret)}</password>
</com.cloudbees.plugins.credentials.impl.UsernamePasswordCredentialsImpl>""",
                )
                if upd.status_code >= 400:
                    self._raise_error(upd, "update_credential")
                return

            resp = client.post(
                f"{self.base_url}/credentials/store/system/domain/_/createCredentials",
                auth=self.auth,
                headers=crumbs,
                data={"json": json.dumps(payload)},
            )
            if resp.status_code >= 400:
                self._raise_error(resp, "create_credential")

    def has_plugin(self, short_name: str) -> bool:
        with httpx.Client(timeout=settings.EXTERNAL_API_TIMEOUT_SECONDS) as client:
            resp = client.get(
                f"{self.base_url}/pluginManager/api/json",
                params={"tree": "plugins[shortName,active,enabled]"},
                auth=self.auth,
            )
            if resp.status_code >= 400:
                self._raise_error(resp, f"has_plugin({short_name})")
            plugins = (resp.json() or {}).get("plugins") or []
            return any(
                p.get("shortName") == short_name
                and p.get("active", True) is not False
                and p.get("enabled", True) is not False
                for p in plugins
            )

    def ensure_plugin_installed(self, short_name: str, wait_seconds: int = 150) -> bool:
        if self.has_plugin(short_name):
            return False
        timeout = max(30.0, float(settings.EXTERNAL_API_TIMEOUT_SECONDS))
        with httpx.Client(timeout=timeout) as client:
            crumbs = self._get_crumb_headers(client)
            resp = client.post(
                f"{self.base_url}/pluginManager/installNecessaryPlugins",
                auth=self.auth,
                headers={**crumbs, "Content-Type": "text/xml; charset=utf-8"},
                content=f'<jenkins><install plugin="{xml_escape(short_name)}@latest" /></jenkins>',
            )
            if resp.status_code >= 400:
                self._raise_error(resp, f"install_plugin({short_name})")

        restarted = False
        attempts = max(1, wait_seconds // 3)
        for attempt in range(attempts):
            time.sleep(3)
            try:
                if self.has_plugin(short_name):
                    return True
                if not restarted and attempt >= 3:
                    with httpx.Client(timeout=timeout) as client:
                        uj = client.get(
                            f"{self.base_url}/updateCenter/api/json",
                            params={"tree": "jobs[name,type,status[success,type]],restartRequiredForCompletion"},
                            auth=self.auth,
                        )
                        if uj.status_code == 200:
                            uj_data = uj.json() or {}
                            jobs = uj_data.get("jobs") or []
                            install_jobs = [
                                j for j in jobs
                                if "install" in str(j.get("type") or "").lower()
                            ]
                            failed_job = next(
                                (
                                    j for j in install_jobs
                                    if isinstance(j.get("status"), dict) and j["status"].get("success") is False
                                ),
                                None,
                            )
                            if failed_job:
                                raise HTTPException(
                                    status_code=status.HTTP_502_BAD_GATEWAY,
                                    detail=f"Jenkins failed to download plugin '{short_name}' ({failed_job.get('name') or 'InstallationJob'}).",
                                )
                            still_downloading = any(
                                (
                                    not isinstance(j.get("status"), dict)
                                    or j["status"].get("success") is None
                                    or any(
                                        k in str(j["status"].get("type") or "").lower()
                                        for k in ("pending", "installing")
                                    )
                                )
                                for j in install_jobs
                            )
                            any_succeeded = any(
                                isinstance(j.get("status"), dict) and j["status"].get("success") is True
                                for j in install_jobs
                            )
                            needs_restart = bool(uj_data.get("restartRequiredForCompletion")) or (
                                not still_downloading and any_succeeded
                            )
                            if needs_restart:
                                restarted = True
                                rc = self._get_crumb_headers(client)
                                client.post(
                                    f"{self.base_url}/safeRestart",
                                    auth=self.auth,
                                    headers=rc,
                                )
            except HTTPException:
                raise
            except Exception:
                pass

        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=(
                f"Jenkins plugin '{short_name}' installation was triggered but is not active yet. "
                "Restart Jenkins or wait for plugin installation to finish and retry."
            ),
        )

    def credential_exists(self, credential_id: str) -> bool:
        encoded_id = quote(credential_id, safe="")
        with httpx.Client(timeout=settings.EXTERNAL_API_TIMEOUT_SECONDS) as client:
            resp = client.get(
                f"{self.base_url}/credentials/store/system/domain/_/credential/{encoded_id}/api/json",
                auth=self.auth,
            )
            return resp.status_code == 200

    def ensure_aws_credentials(
        self,
        credential_id: str,
        access_key: str,
        secret_key: str,
        description: str = "",
    ) -> Dict[str, Any]:
        plugin_newly_installed = self.ensure_plugin_installed("aws-credentials")
        desc = description or f"Managed AWS credential {credential_id}"
        encoded_id = quote(credential_id, safe="")
        check_url = f"{self.base_url}/credentials/store/system/domain/_/credential/{encoded_id}/api/json"
        xml_body = (
            "<com.cloudbees.jenkins.plugins.awscredentials.AWSCredentialsImpl>\n"
            "  <scope>GLOBAL</scope>\n"
            f"  <id>{xml_escape(credential_id)}</id>\n"
            f"  <description>{xml_escape(desc)}</description>\n"
            f"  <accessKey>{xml_escape(access_key)}</accessKey>\n"
            f"  <secretKey>{xml_escape(secret_key)}</secretKey>\n"
            "  <iamRoleArn></iamRoleArn>\n"
            "  <iamMfaSerialNumber></iamMfaSerialNumber>\n"
            "</com.cloudbees.jenkins.plugins.awscredentials.AWSCredentialsImpl>"
        )

        with httpx.Client(timeout=settings.EXTERNAL_API_TIMEOUT_SECONDS, follow_redirects=True) as client:
            if client.get(check_url, auth=self.auth).status_code == 200:
                crumbs = self._get_crumb_headers(client)
                upd = client.post(
                    f"{self.base_url}/credentials/store/system/domain/_/credential/{encoded_id}/config.xml",
                    auth=self.auth,
                    headers={**crumbs, "Content-Type": "application/xml"},
                    content=xml_body,
                )
                if upd.status_code < 400 and client.get(check_url, auth=self.auth).status_code == 200:
                    return {"action": "updated", "plugin_newly_installed": plugin_newly_installed}
                del_crumbs = self._get_crumb_headers(client)
                client.post(
                    f"{self.base_url}/credentials/store/system/domain/_/credential/{encoded_id}/doDelete",
                    auth=self.auth,
                    headers=del_crumbs,
                )

            # Primary: XML REST API avoids Stapler 302 form-binding silent failures
            xml_crumbs = self._get_crumb_headers(client)
            xml_resp = client.post(
                f"{self.base_url}/credentials/store/system/domain/_/createCredentials",
                auth=self.auth,
                headers={**xml_crumbs, "Content-Type": "application/xml"},
                content=xml_body,
            )
            if xml_resp.status_code < 400 and client.get(check_url, auth=self.auth).status_code == 200:
                return {"action": "created", "plugin_newly_installed": plugin_newly_installed}

            # Fallback: Stapler JSON form with both stapler-class and $class
            form_crumbs = self._get_crumb_headers(client)
            payload = {
                "": "0",
                "credentials": {
                    "scope": "GLOBAL",
                    "id": credential_id,
                    "accessKey": access_key,
                    "secretKey": secret_key,
                    "description": desc,
                    "iamRoleArn": "",
                    "iamMfaSerialNumber": "",
                    "stapler-class": "com.cloudbees.jenkins.plugins.awscredentials.AWSCredentialsImpl",
                    "$class": "com.cloudbees.jenkins.plugins.awscredentials.AWSCredentialsImpl",
                },
            }
            form_resp = client.post(
                f"{self.base_url}/credentials/store/system/domain/_/createCredentials",
                auth=self.auth,
                headers=form_crumbs,
                data={"json": json.dumps(payload)},
            )
            if client.get(check_url, auth=self.auth).status_code == 200:
                return {"action": "created", "plugin_newly_installed": plugin_newly_installed}

            raise HTTPException(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail=(
                    f"Jenkins did not persist AWS credential '{credential_id}' "
                    f"(XML HTTP {xml_resp.status_code}, Form HTTP {form_resp.status_code}). "
                    "Ensure the aws-credentials plugin is active and retry."
                ),
            )

    def job_exists(self, job_name: str) -> bool:
        with httpx.Client(timeout=settings.EXTERNAL_API_TIMEOUT_SECONDS) as client:
            resp = client.get(f"{self.base_url}/job/{quote(job_name, safe='')}/api/json", auth=self.auth)
            return resp.status_code == 200

    def create_or_update_job(self, job_name: str, config_xml: str) -> str:
        with httpx.Client(timeout=settings.EXTERNAL_API_TIMEOUT_SECONDS) as client:
            crumbs = self._get_crumb_headers(client)
            headers = {**crumbs, "Content-Type": "application/xml; charset=utf-8"}
            if self.job_exists(job_name):
                resp = client.post(
                    f"{self.base_url}/job/{quote(job_name, safe='')}/config.xml",
                    auth=self.auth,
                    headers=headers,
                    content=config_xml.encode("utf-8"),
                )
                if resp.status_code >= 400:
                    self._raise_error(resp, f"update_job({job_name})")
                return "updated"

            resp = client.post(
                f"{self.base_url}/createItem",
                params={"name": job_name},
                auth=self.auth,
                headers=headers,
                content=config_xml.encode("utf-8"),
            )
            if resp.status_code >= 400:
                self._raise_error(resp, f"create_job({job_name})")
            return "created"

    def trigger_multibranch_scan(self, job_name: str) -> None:
        with httpx.Client(timeout=settings.EXTERNAL_API_TIMEOUT_SECONDS) as client:
            crumbs = self._get_crumb_headers(client)
            resp = client.post(
                f"{self.base_url}/job/{quote(job_name, safe='')}/build",
                auth=self.auth,
                headers=crumbs,
                params={"delay": "0sec"},
            )
            if resp.status_code >= 400:
                self._raise_error(resp, f"trigger_multibranch_scan({job_name})")

    def trigger_build(
        self,
        job_name: str,
        branch: Optional[str] = None,
        is_multibranch: bool = False,
        parameters: Optional[Dict[str, Any]] = None,
    ) -> Optional[int]:
        if is_multibranch and branch:
            encoded_branch = quote(branch, safe="")
            job_path = f"/job/{quote(job_name, safe='')}/job/{encoded_branch}"
        else:
            job_path = f"/job/{quote(job_name, safe='')}"

        with httpx.Client(timeout=settings.EXTERNAL_API_TIMEOUT_SECONDS) as client:
            crumbs = self._get_crumb_headers(client)
            endpoint = f"{self.base_url}{job_path}/buildWithParameters" if parameters else f"{self.base_url}{job_path}/build"
            resp = client.post(
                endpoint,
                auth=self.auth,
                headers=crumbs,
                params=parameters or None,
            )
            if resp.status_code == 404 and is_multibranch:
                # Branch may not have been indexed yet; scan parent first
                self.trigger_multibranch_scan(job_name)
                resp = client.post(endpoint, auth=self.auth, headers=crumbs, params=parameters or None)
            if resp.status_code == 400 and parameters and "not parameterized" in resp.text.lower():
                resp = client.post(f"{self.base_url}{job_path}/build", auth=self.auth, headers=crumbs)
            if resp.status_code >= 400:
                self._raise_error(resp, f"trigger_build({job_path})")
            loc = resp.headers.get("location", "")
            if "/queue/item/" in loc:
                try:
                    return int(loc.rstrip("/").split("/")[-1])
                except ValueError:
                    return None
            return None

    def get_builds(self, job_name: str, branch: Optional[str] = None, is_multibranch: bool = False) -> List[Dict[str, Any]]:
        if is_multibranch and branch:
            job_path = f"/job/{quote(job_name, safe='')}/job/{quote(branch, safe='')}"
        else:
            job_path = f"/job/{quote(job_name, safe='')}"

        with httpx.Client(timeout=settings.EXTERNAL_API_TIMEOUT_SECONDS) as client:
            resp = client.get(
                f"{self.base_url}{job_path}/api/json",
                params={"tree": "builds[number,result,building,timestamp,duration,url,actions[causes[shortDescription,userName]]]"},
                auth=self.auth,
            )
            if resp.status_code == 404:
                return []
            if resp.status_code >= 400:
                self._raise_error(resp, f"get_builds({job_path})")
            return resp.json().get("builds") or []

    def get_build_details(
        self,
        job_name: str,
        build_number: int,
        branch: Optional[str] = None,
        is_multibranch: bool = False,
    ) -> Dict[str, Any]:
        if is_multibranch and branch:
            job_path = f"/job/{quote(job_name, safe='')}/job/{quote(branch, safe='')}"
        else:
            job_path = f"/job/{quote(job_name, safe='')}"

        with httpx.Client(timeout=settings.EXTERNAL_API_TIMEOUT_SECONDS) as client:
            resp = client.get(
                f"{self.base_url}{job_path}/{build_number}/api/json",
                auth=self.auth,
            )
            if resp.status_code >= 400:
                self._raise_error(resp, f"get_build_details({job_path}#{build_number})")
            details = resp.json()

            # Extract Git commit SHA, message, author if present in Jenkins actions/changeSets
            commit_id = details.get("commit_id")
            commit_message = details.get("commit_message")
            commit_author = details.get("commit_author")
            for act in details.get("actions") or []:
                if not isinstance(act, dict):
                    continue
                rev = act.get("lastBuiltRevision") or {}
                if isinstance(rev, dict) and rev.get("SHA1") and not commit_id:
                    commit_id = str(rev["SHA1"])
                by_branch = act.get("buildsByBranchName") or {}
                if isinstance(by_branch, dict) and not commit_id:
                    for entry in by_branch.values():
                        if isinstance(entry, dict):
                            b_rev = entry.get("revision") or {}
                            if isinstance(b_rev, dict) and b_rev.get("SHA1"):
                                commit_id = str(b_rev["SHA1"])
                                break
            for cs in details.get("changeSets") or []:
                if not isinstance(cs, dict):
                    continue
                items = cs.get("items") or []
                if items and isinstance(items[0], dict):
                    first = items[0]
                    if not commit_id and first.get("commitId"):
                        commit_id = str(first["commitId"])
                    if not commit_message and (first.get("msg") or first.get("comment")):
                        commit_message = str(first.get("msg") or first.get("comment"))
                    if not commit_author and isinstance(first.get("author"), dict):
                        commit_author = first["author"].get("fullName")
                    break

            if commit_id:
                details["commit_id"] = commit_id
            if commit_message:
                details["commit_message"] = commit_message
            if commit_author:
                details["commit_author"] = commit_author

            wfapi_resp = client.get(
                f"{self.base_url}{job_path}/{build_number}/wfapi/describe",
                auth=self.auth,
            )
            stages = wfapi_resp.json().get("stages", []) if wfapi_resp.status_code == 200 else []
            details["wfapi_stages"] = stages
            return details

    def get_build_artifact_text(
        self,
        job_name: str,
        build_number: int,
        relative_path: str,
        branch: Optional[str] = None,
        is_multibranch: bool = False,
    ) -> Optional[str]:
        clean_parts = [p for p in str(relative_path or "").replace("\\", "/").split("/") if p and p not in (".", "..")]
        if not clean_parts:
            return None
        encoded_rel = "/".join(quote(p, safe="") for p in clean_parts)
        if is_multibranch and branch:
            job_path = f"/job/{quote(job_name, safe='')}/job/{quote(branch, safe='')}"
        else:
            job_path = f"/job/{quote(job_name, safe='')}"

        with httpx.Client(timeout=settings.EXTERNAL_API_TIMEOUT_SECONDS) as client:
            resp = client.get(
                f"{self.base_url}{job_path}/{build_number}/artifact/{encoded_rel}",
                auth=self.auth,
            )
            if resp.status_code == 404:
                return None
            if resp.status_code >= 400:
                return None
            return resp.text

    def get_build_console(
        self,
        job_name: str,
        build_number: int,
        branch: Optional[str] = None,
        is_multibranch: bool = False,
        start: int = 0,
    ) -> Dict[str, Any]:
        if is_multibranch and branch:
            job_path = f"/job/{quote(job_name, safe='')}/job/{quote(branch, safe='')}"
        else:
            job_path = f"/job/{quote(job_name, safe='')}"

        with httpx.Client(timeout=settings.EXTERNAL_API_TIMEOUT_SECONDS) as client:
            resp = client.get(
                f"{self.base_url}{job_path}/{build_number}/logText/progressiveText",
                params={"start": start},
                auth=self.auth,
            )
            if resp.status_code >= 400:
                self._raise_error(resp, f"get_build_console({job_path}#{build_number})")
            return {
                "text": resp.text,
                "next_start": int(resp.headers.get("x-text-size", start) or start),
                "has_more": resp.headers.get("x-more-data", "false").lower() == "true",
            }

    def stop_build(
        self,
        job_name: str,
        build_number: int,
        branch: Optional[str] = None,
        is_multibranch: bool = False,
    ) -> None:
        if is_multibranch and branch:
            job_path = f"/job/{quote(job_name, safe='')}/job/{quote(branch, safe='')}"
        else:
            job_path = f"/job/{quote(job_name, safe='')}"

        with httpx.Client(timeout=settings.EXTERNAL_API_TIMEOUT_SECONDS) as client:
            crumbs = self._get_crumb_headers(client)
            resp = client.post(
                f"{self.base_url}{job_path}/{build_number}/stop",
                auth=self.auth,
                headers=crumbs,
            )
            if resp.status_code >= 400:
                self._raise_error(resp, f"stop_build({job_path}#{build_number})")

    def delete_job(self, job_name: str) -> None:
        with httpx.Client(timeout=settings.EXTERNAL_API_TIMEOUT_SECONDS) as client:
            crumbs = self._get_crumb_headers(client)
            resp = client.post(
                f"{self.base_url}/job/{quote(job_name, safe='')}/doDelete",
                auth=self.auth,
                headers=crumbs,
            )
            if resp.status_code not in (200, 204, 302, 404):
                self._raise_error(resp, f"delete_job({job_name})")

    def forward_github_webhook(self, event_type: str, delivery_id: str, raw_body: bytes, signature: str = "") -> int:
        headers = {
            "Content-Type": "application/json",
            "X-GitHub-Event": event_type,
            "X-GitHub-Delivery": delivery_id,
        }
        if signature:
            headers["X-Hub-Signature-256"] = signature

        with httpx.Client(timeout=settings.EXTERNAL_API_TIMEOUT_SECONDS) as client:
            resp = client.post(
                f"{self.base_url}/github-webhook/",
                headers=headers,
                content=raw_body,
            )
            return resp.status_code
