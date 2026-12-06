import React from 'react';
import {
  Activity,
  Clock,
  ExternalLink,
  GitBranch,
  GitCommit,
  Info,
  Loader2,
  RefreshCw,
} from 'lucide-react';
import { PipelineExecution } from '../../types/cicd';
import { formatDuration, formatRelativeTime } from '../../utils/formatters';
import { StatusBadge } from '../StatusBadge';
import { JenkinsBuildSummary, SonarBuildReport, SonarBuildResponse } from './types';
import { formatIsoDateTime } from './utils';

interface SonarBuildHeaderProps {
  pipelineMode: string;
  branchName: string;
  jenkinsBuilds: JenkinsBuildSummary[];
  selectedBuildNumber: number | null;
  onSelectBuildNumber: (buildNum: number) => void;
  buildReport: SonarBuildResponse | null;
  selectedStepReport: SonarBuildReport | null;
  selectedStepKey: string;
  onSelectStepKey: (stepKey: string) => void;
  loading: boolean;
  refreshing: boolean;
  onRefresh: () => void;
  sonarServiceUrl?: string;
}

function mapJenkinsStatus(result?: string | null, building?: boolean): PipelineExecution['status'] {
  if (building) return 'Running';
  switch (String(result || '').toUpperCase()) {
    case 'SUCCESS':
      return 'Success';
    case 'FAILURE':
    case 'FAILED':
      return 'Failed';
    case 'ABORTED':
      return 'Aborted';
    case 'UNSTABLE':
      return 'WaitingApproval';
    case 'RUNNING':
      return 'Running';
    default:
      return 'Pending';
  }
}

export const SonarBuildHeader: React.FC<SonarBuildHeaderProps> = ({
  pipelineMode,
  branchName,
  jenkinsBuilds,
  selectedBuildNumber,
  onSelectBuildNumber,
  buildReport,
  selectedStepReport,
  selectedStepKey,
  onSelectStepKey,
  loading,
  refreshing,
  onRefresh,
  sonarServiceUrl,
}) => {
  const activeBuild =
    jenkinsBuilds.find((b) => b.number === selectedBuildNumber) || jenkinsBuilds[0] || null;

  const jenkinsStatusRaw = buildReport?.jenkins_build?.status || activeBuild?.result || null;
  const isBuilding = Boolean(activeBuild?.building || jenkinsStatusRaw === 'Running');
  const mappedJenkinsStatus = mapJenkinsStatus(jenkinsStatusRaw, isBuilding);
  const durationMs =
    buildReport?.jenkins_build?.duration_ms ?? activeBuild?.duration ?? 0;

  const projectKey =
    selectedStepReport?.project_key ||
    buildReport?.configured_scan_steps?.[0]?.project_key ||
    null;

  const commitSha =
    selectedStepReport?.commit_id ||
    buildReport?.jenkins_build?.commit_id ||
    activeBuild?.commit_id ||
    null;

  const analyzedAt = selectedStepReport?.analyzed_at || null;
  const processingStatus =
    selectedStepReport?.collection_status || buildReport?.ui_state || 'IDLE';

  const baseUrl =
    buildReport?.sonarqube_instance?.service_url || sonarServiceUrl || '';
  const viewSonarUrl =
    selectedStepReport?.dashboard_url ||
    (baseUrl && projectKey
      ? `${baseUrl.replace(/\/+$/, '')}/dashboard?id=${encodeURIComponent(projectKey)}`
      : baseUrl);

  const showLatestNotice = Boolean(
    selectedStepReport?.native_ui_shows_latest_notice && viewSonarUrl
  );

  const steps = buildReport?.steps || [];

  return (
    <div className="rounded-xl border border-[#232836] bg-[#121620] p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          {/* Jenkins Build Dropdown */}
          <div>
            <label className="block text-[10px] uppercase tracking-wider text-[#7B859C] mb-1">
              Jenkins Build ({pipelineMode === 'Multibranch' ? branchName : 'Single Branch'})
            </label>
            <select
              aria-label="Select Jenkins Build"
              value={selectedBuildNumber ?? activeBuild?.number ?? ''}
              onChange={(e) => onSelectBuildNumber(Number(e.target.value))}
              className="px-3 py-1.5 rounded-md bg-[#0B0D12] border border-[#283044] focus:border-[#00ADE4] focus:outline-none text-xs text-white font-mono min-w-[240px]"
            >
              {jenkinsBuilds.map((b) => (
                <option key={b.number} value={b.number}>
                  #{b.number} — {b.building ? 'RUNNING' : b.result || 'UNKNOWN'} (
                  {b.timestamp ? formatRelativeTime(new Date(b.timestamp).toISOString()) : '—'})
                </option>
              ))}
            </select>
          </div>

          {/* Multiple SonarQube Scans Selector */}
          {steps.length > 1 && (
            <div>
              <label className="block text-[10px] uppercase tracking-wider text-[#7B859C] mb-1">
                Scan Step ({steps.length})
              </label>
              <select
                aria-label="Select SonarQube Scan Step"
                value={selectedStepKey || selectedStepReport?.step_key || ''}
                onChange={(e) => onSelectStepKey(e.target.value)}
                className="px-3 py-1.5 rounded-md bg-[#0B0D12] border border-[#283044] focus:border-[#00ADE4] focus:outline-none text-xs text-white font-mono"
              >
                {steps.map((st, idx) => (
                  <option key={st.step_key} value={st.step_key}>
                    #{idx + 1} {st.step_name} ({st.project_key})
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="h-8 w-px bg-[#232836] hidden sm:block" />

          {/* Build Number, Jenkins Status, Branch, Duration */}
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="px-2 py-0.5 rounded bg-[#0B0D12] border border-[#283044] text-xs font-mono font-semibold text-white">
              Build #{selectedBuildNumber ?? activeBuild?.number ?? '—'}
            </span>

            <div className="inline-flex items-center gap-1.5 text-[11px] text-[#8C96AA]">
              <span>Jenkins:</span>
              <StatusBadge status={mappedJenkinsStatus} />
            </div>

            {branchName && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#161D2C] border border-[#263147] text-[11px] font-mono text-[#38C6F4]">
                <GitBranch className="w-3 h-3" />
                <span>{branchName}</span>
              </span>
            )}

            <span className="inline-flex items-center gap-1 text-xs text-[#9BA5BA] font-mono tabular-nums">
              <Clock className="w-3 h-3 text-[#7B859C]" />
              <span>{durationMs ? formatDuration(durationMs) : 'N/A'}</span>
            </span>

            {(isBuilding || processingStatus === 'PROCESSING') && (
              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#38C6F4]">
                <Loader2 className="w-3 h-3 animate-spin" />
                <span>Processing</span>
              </span>
            )}
          </div>
        </div>

        {/* Actions */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onRefresh}
            disabled={loading || refreshing}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[#283044] bg-[#161B26] hover:bg-[#1E2434] disabled:opacity-60 text-xs font-medium text-[#D5DAE6] cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading || refreshing ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>

          {viewSonarUrl ? (
            <a
              href={viewSonarUrl}
              target="_blank"
              rel="noreferrer"
              title={
                showLatestNotice
                  ? 'Note: SonarQube native project view displays the latest analysis on SonarQube rather than this historical build snapshot.'
                  : 'Open project in SonarQube'
              }
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#0278D5] hover:bg-[#008CEB] text-xs font-semibold text-white"
            >
              <span>View in SonarQube</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          ) : (
            <button
              type="button"
              disabled
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[#232836] bg-[#0E121A] text-xs font-medium text-[#6B768C] cursor-not-allowed"
            >
              <span>View in SonarQube</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Metadata Strip */}
      <div className="pt-2.5 border-t border-[#1D2230] flex flex-wrap items-center justify-between gap-3 text-[11px] text-[#9BA5BA]">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 font-mono">
          <span>
            Project Key:{' '}
            <span className="text-white">{projectKey || 'N/A'}</span>
          </span>
          <span>
            Analyzed:{' '}
            <span className="text-[#D5DAE6]">
              {analyzedAt ? formatIsoDateTime(analyzedAt) : 'N/A'}
            </span>
          </span>
          <span className="inline-flex items-center gap-1">
            <Activity className="w-3 h-3 text-[#38C6F4]" />
            <span>Status:</span>
            <span className="text-[#D5DAE6]">{processingStatus}</span>
          </span>
          <span className="inline-flex items-center gap-1">
            <GitCommit className="w-3 h-3 text-[#7B859C]" />
            <span>Commit:</span>
            <span className="text-[#D5DAE6]">
              {commitSha ? commitSha.slice(0, 10) : 'N/A'}
            </span>
          </span>
          {buildReport?.sonarqube_instance?.version && (
            <span>
              SonarQube:{' '}
              <span className="text-[#D5DAE6]">
                v{buildReport.sonarqube_instance.version}
                {buildReport.sonarqube_instance.edition
                  ? ` (${buildReport.sonarqube_instance.edition})`
                  : ''}
              </span>
            </span>
          )}
        </div>

        {showLatestNotice && (
          <div className="inline-flex items-center gap-1.5 text-[11px] text-amber-300/90 bg-amber-500/10 border border-amber-500/25 px-2.5 py-1 rounded">
            <Info className="w-3.5 h-3.5 shrink-0" />
            <span>
              External SonarQube link shows the latest project state; metrics below belong strictly to build #
              {selectedBuildNumber ?? activeBuild?.number}.
            </span>
          </div>
        )}
      </div>
    </div>
  );
};
