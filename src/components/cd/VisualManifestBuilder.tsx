import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FileCode2,
  GitPullRequest,
  Loader2,
  Plus,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { cdApi } from '../../services/gitops/cdApi';
import { useGitOps } from '../../context/GitOpsContext';
import { useApp } from '../../context/AppContext';

export interface VisualManifestBuilderProps {
  initialSpec?: Record<string, any>;
  defaultRepoId?: string;
  defaultBranch?: string;
  defaultBasePath?: string;
  onCommitted?: (result: {
    repositoryId: string;
    branch: string;
    basePath: string;
    outputFormat: 'k8s' | 'helm' | 'kustomize';
    appName: string;
    commitSha?: string;
    prUrl?: string;
  }) => void;
}

export const VisualManifestBuilder: React.FC<VisualManifestBuilderProps> = ({
  initialSpec,
  defaultRepoId,
  defaultBranch = 'main',
  defaultBasePath = '',
  onCommitted,
}) => {
  const { gitops } = useGitOps();
  const { addToast } = useApp();

  const gitRepos = gitops.repositories.filter((r) => r.type === 'Git');

  const [appName, setAppName] = useState(String(initialSpec?.name || initialSpec?.appName || 'my-service'));
  const [namespace, setNamespace] = useState(String(initialSpec?.namespace || 'default'));
  const [workloadKind, setWorkloadKind] = useState<string>(String(initialSpec?.workloadKind || 'Deployment'));
  const [image, setImage] = useState(String(initialSpec?.image || 'ghcr.io/org/service'));
  const [imageTag, setImageTag] = useState(String(initialSpec?.imageTag || 'v1.0.0'));
  const [replicas, setReplicas] = useState<number>(Number(initialSpec?.replicas || 2));
  const [containerPort, setContainerPort] = useState<number>(
    Number(initialSpec?.containerPort || initialSpec?.ports?.[0]?.containerPort || 8080)
  );
  const [cronSchedule, setCronSchedule] = useState(String(initialSpec?.cronSchedule || '0 * * * *'));
  const [rolloutStrategy, setRolloutStrategy] = useState<'canary' | 'blueGreen'>(
    initialSpec?.rollout?.strategy === 'blueGreen' ? 'blueGreen' : 'canary'
  );

  // Resources & GPU
  const [cpuRequest, setCpuRequest] = useState(String(initialSpec?.resources?.cpuRequest || '200m'));
  const [cpuLimit, setCpuLimit] = useState(String(initialSpec?.resources?.cpuLimit || '1000m'));
  const [memoryRequest, setMemoryRequest] = useState(String(initialSpec?.resources?.memoryRequest || '256Mi'));
  const [memoryLimit, setMemoryLimit] = useState(String(initialSpec?.resources?.memoryLimit || '1Gi'));
  const [gpuCount, setGpuCount] = useState<number>(Number(initialSpec?.resources?.gpuCount || 0));

  // Networking & Storage
  const [enableService, setEnableService] = useState<boolean>(initialSpec?.service?.enabled ?? true);
  const [serviceType, setServiceType] = useState(String(initialSpec?.service?.type || 'ClusterIP'));
  const [servicePort, setServicePort] = useState<number>(Number(initialSpec?.service?.port || 80));
  const [enableIngress, setEnableIngress] = useState<boolean>(Boolean(initialSpec?.ingress?.enabled));
  const [ingressHost, setIngressHost] = useState(String(initialSpec?.ingress?.host || ''));
  const [ingressTlsSecret, setIngressTlsSecret] = useState(String(initialSpec?.ingress?.tlsSecretName || ''));
  const [enablePvc, setEnablePvc] = useState<boolean>(Boolean(initialSpec?.storage?.enabled));
  const [pvcSize, setPvcSize] = useState(String(initialSpec?.storage?.size || '10Gi'));
  const [pvcMountPath, setPvcMountPath] = useState(String(initialSpec?.storage?.mountPath || '/var/lib/app/data'));
  const [storageClassName, setStorageClassName] = useState(String(initialSpec?.storage?.storageClassName || ''));

  // Scaling, Probes, Security, PDB
  const [enableHpa, setEnableHpa] = useState<boolean>(Boolean(initialSpec?.hpa?.enabled));
  const [hpaMin, setHpaMin] = useState<number>(Number(initialSpec?.hpa?.minReplicas || 2));
  const [hpaMax, setHpaMax] = useState<number>(Number(initialSpec?.hpa?.maxReplicas || 8));
  const [hpaCpu, setHpaCpu] = useState<number>(Number(initialSpec?.hpa?.targetCpuUtilization || 75));
  const [enableProbes, setEnableProbes] = useState<boolean>(true);
  const [livenessPath, setLivenessPath] = useState('/healthz');
  const [readinessPath, setReadinessPath] = useState('/ready');
  const [runAsNonRoot, setRunAsNonRoot] = useState<boolean>(initialSpec?.securityContext?.runAsNonRoot ?? true);
  const [readOnlyRootFs, setReadOnlyRootFs] = useState<boolean>(Boolean(initialSpec?.securityContext?.readOnlyRootFilesystem));
  const [enablePdb, setEnablePdb] = useState<boolean>(Boolean(initialSpec?.pdb?.enabled));

  // ConfigMap & SecretRefs (never inline secrets)
  const [configVars, setConfigVars] = useState<{ key: string; value: string }[]>([]);
  const [secretRefs, setSecretRefs] = useState<{ name: string; secretName: string; secretKey: string }[]>([]);
  const [imagePullSecretName, setImagePullSecretName] = useState(
    String(initialSpec?.imagePullSecretName || gitops.containerRegistries[0]?.imagePullSecretName || '')
  );

  // Output & Git Commit Settings
  const [outputFormat, setOutputFormat] = useState<'k8s' | 'helm' | 'kustomize'>('k8s');
  const [repoId, setRepoId] = useState(defaultRepoId || gitRepos[0]?.id || '');
  const [branch, setBranch] = useState(defaultBranch);
  const [basePath, setBasePath] = useState(defaultBasePath);
  const [commitMode, setCommitMode] = useState<'DirectCommit' | 'PullRequest'>('PullRequest');

  const [generating, setGenerating] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [generatedFiles, setGeneratedFiles] = useState<{ path: string; content: string }[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [errorMsg, setErrorMsg] = useState('');
  const [commitResult, setCommitResult] = useState<{ mode: string; commit_sha?: string; pr_url?: string } | null>(null);

  useEffect(() => {
    if (!repoId && gitRepos[0]?.id) {
      setRepoId(gitRepos[0].id);
    }
  }, [gitRepos, repoId]);

  const buildSpecPayload = (): Record<string, unknown> => ({
    name: appName.trim(),
    namespace: namespace.trim() || 'default',
    workloadKind,
    image: image.trim(),
    imageTag: imageTag.trim() || 'latest',
    replicas,
    containerPort,
    ports: [{ name: 'http', containerPort, protocol: 'TCP' }],
    cronSchedule: workloadKind === 'CronJob' ? cronSchedule : undefined,
    rollout: workloadKind === 'Rollout' ? { strategy: rolloutStrategy } : undefined,
    resources: {
      cpuRequest,
      cpuLimit,
      memoryRequest,
      memoryLimit,
      ...(gpuCount > 0 ? { gpuCount, gpuResource: 'nvidia.com/gpu' } : {}),
    },
    service: { enabled: enableService, type: serviceType, port: servicePort },
    ingress: {
      enabled: enableIngress,
      host: ingressHost.trim() || `${appName.trim()}.apps.internal`,
      tlsSecretName: ingressTlsSecret.trim() || undefined,
    },
    storage: {
      enabled: enablePvc,
      size: pvcSize,
      mountPath: pvcMountPath,
      storageClassName: storageClassName.trim() || undefined,
    },
    hpa: {
      enabled: enableHpa,
      minReplicas: hpaMin,
      maxReplicas: hpaMax,
      targetCpuUtilization: hpaCpu,
    },
    probes: enableProbes
      ? {
          livenessProbe: { enabled: true, type: 'httpGet', path: livenessPath, port: containerPort },
          readinessProbe: { enabled: true, type: 'httpGet', path: readinessPath, port: containerPort },
        }
      : {},
    securityContext: {
      runAsNonRoot,
      readOnlyRootFilesystem: readOnlyRootFs,
      allowPrivilegeEscalation: false,
    },
    pdb: { enabled: enablePdb, minAvailable: 1 },
    configMapData: Object.fromEntries(configVars.filter((v) => v.key.trim()).map((v) => [v.key.trim(), v.value])),
    envVars: secretRefs
      .filter((s) => s.name.trim() && s.secretName.trim())
      .map((s) => ({
        name: s.name.trim(),
        secretName: s.secretName.trim(),
        secretKey: s.secretKey.trim() || s.name.trim(),
      })),
    imagePullSecretName: imagePullSecretName.trim() || undefined,
  });

  const handleGeneratePreview = async () => {
    setGenerating(true);
    setErrorMsg('');
    try {
      const res = await cdApi.generateManifests({
        spec: buildSpecPayload(),
        outputFormat,
        basePath: basePath.trim() || `apps/${appName.trim()}`,
      });
      setGeneratedFiles(res.files || []);
      setWarnings(res.warnings || []);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Manifest generation failed.');
    } finally {
      setGenerating(false);
    }
  };

  const handleCommitToGit = async () => {
    if (!repoId) {
      setErrorMsg('Select a connected Git repository first.');
      return;
    }
    setCommitting(true);
    setErrorMsg('');
    try {
      const effectivePath = basePath.trim() || `apps/${appName.trim()}`;
      const res = await cdApi.commitManifests({
        repositoryId: repoId,
        branch: branch.trim() || 'main',
        spec: buildSpecPayload(),
        outputFormat,
        basePath: effectivePath,
        commitMode,
      });
      setGeneratedFiles(res.bundle.files || []);
      setCommitResult(res.git);
      addToast({
        type: 'success',
        title: res.git.pr_url ? 'Pull Request Opened' : 'Manifests Committed to Git',
        description: res.git.pr_url || `Commit ${res.git.commit_sha?.slice(0, 7) || ''}`,
      });
      onCommitted?.({
        repositoryId: repoId,
        branch: branch.trim() || 'main',
        basePath: effectivePath,
        outputFormat,
        appName: appName.trim(),
        commitSha: res.git.commit_sha,
        prUrl: res.git.pr_url,
      });
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to commit manifests to Git repository.');
    } finally {
      setCommitting(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-[#232836] bg-[#121620] p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 text-xs font-semibold text-white">
              <Sparkles className="w-4 h-4 text-[#38C6F4]" />
              <span>Visual Manifest Builder (Kubernetes YAML · Helm Chart · Kustomize)</span>
            </div>
            <p className="text-[11px] text-[#8C96AA] mt-0.5">
              Hardened securityContext defaults enabled. Secrets use Kubernetes SecretKeyRef only (no plaintext values).
            </p>
          </div>
          <div className="flex items-center gap-1.5 rounded border border-[#262C3D] bg-[#0B0E14] p-0.5">
            {([
              { id: 'k8s', label: 'Kubernetes YAML' },
              { id: 'helm', label: 'Helm Chart' },
              { id: 'kustomize', label: 'Kustomize' },
            ] as const).map((fmt) => (
              <button
                key={fmt.id}
                type="button"
                onClick={() => setOutputFormat(fmt.id)}
                className={`px-2.5 py-1 rounded text-[11px] cursor-pointer ${
                  outputFormat === fmt.id ? 'bg-[#0278D5] text-white font-semibold' : 'text-[#8C96AA] hover:text-white'
                }`}
              >
                {fmt.label}
              </button>
            ))}
          </div>
        </div>

        {/* Workload & Image */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div>
            <label className="block text-[11px] text-[#8C96AA] mb-1">Workload Kind</label>
            <select
              value={workloadKind}
              onChange={(e) => setWorkloadKind(e.target.value)}
              className="w-full rounded border border-[#262C3D] bg-[#0D1017] px-2.5 py-1.5 text-xs text-white"
            >
              <option value="Deployment">Deployment</option>
              <option value="StatefulSet">StatefulSet</option>
              <option value="DaemonSet">DaemonSet</option>
              <option value="Job">Job</option>
              <option value="CronJob">CronJob</option>
              <option value="Rollout">Argo Rollout (Canary / Blue-Green)</option>
            </select>
          </div>
          <div>
            <label className="block text-[11px] text-[#8C96AA] mb-1">App / Resource Name *</label>
            <input
              type="text"
              value={appName}
              onChange={(e) => setAppName(e.target.value)}
              className="w-full rounded border border-[#262C3D] bg-[#0D1017] px-2.5 py-1.5 text-xs font-mono text-white"
            />
          </div>
          <div>
            <label className="block text-[11px] text-[#8C96AA] mb-1">Container Image *</label>
            <input
              type="text"
              value={image}
              onChange={(e) => setImage(e.target.value)}
              className="w-full rounded border border-[#262C3D] bg-[#0D1017] px-2.5 py-1.5 text-xs font-mono text-white"
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[11px] text-[#8C96AA] mb-1">Tag</label>
              <input
                type="text"
                value={imageTag}
                onChange={(e) => setImageTag(e.target.value)}
                className="w-full rounded border border-[#262C3D] bg-[#0D1017] px-2 py-1.5 text-xs font-mono text-white"
              />
            </div>
            <div>
              <label className="block text-[11px] text-[#8C96AA] mb-1">Replicas / Port</label>
              <div className="flex gap-1">
                <input
                  type="number"
                  min={1}
                  value={replicas}
                  onChange={(e) => setReplicas(Number(e.target.value) || 1)}
                  className="w-1/2 rounded border border-[#262C3D] bg-[#0D1017] px-1.5 py-1.5 text-xs font-mono text-white tabular-nums"
                />
                <input
                  type="number"
                  value={containerPort}
                  onChange={(e) => setContainerPort(Number(e.target.value) || 8080)}
                  className="w-1/2 rounded border border-[#262C3D] bg-[#0D1017] px-1.5 py-1.5 text-xs font-mono text-white tabular-nums"
                />
              </div>
            </div>
          </div>
        </div>

        {/* Conditional Workload Options */}
        {workloadKind === 'CronJob' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] text-[#8C96AA] mb-1">Cron Schedule</label>
              <input
                type="text"
                value={cronSchedule}
                onChange={(e) => setCronSchedule(e.target.value)}
                placeholder="0 * * * *"
                className="w-full rounded border border-[#262C3D] bg-[#0D1017] px-2.5 py-1.5 text-xs font-mono text-white"
              />
            </div>
          </div>
        )}
        {workloadKind === 'Rollout' && (
          <div className="flex items-center gap-4 text-xs text-[#C8D0E0]">
            <span>Rollout Strategy:</span>
            {(['canary', 'blueGreen'] as const).map((s) => (
              <label key={s} className="flex items-center gap-1.5 cursor-pointer">
                <input
                  type="radio"
                  checked={rolloutStrategy === s}
                  onChange={() => setRolloutStrategy(s)}
                />
                <span>{s === 'canary' ? 'Canary Progressive Delivery' : 'Blue-Green Active/Preview'}</span>
              </label>
            ))}
          </div>
        )}

        {/* Resources & GPU */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
          <div>
            <label className="block text-[11px] text-[#8C96AA] mb-1">CPU Request</label>
            <input
              type="text"
              value={cpuRequest}
              onChange={(e) => setCpuRequest(e.target.value)}
              className="w-full rounded border border-[#262C3D] bg-[#0D1017] px-2.5 py-1.5 text-xs font-mono text-white"
            />
          </div>
          <div>
            <label className="block text-[11px] text-[#8C96AA] mb-1">CPU Limit</label>
            <input
              type="text"
              value={cpuLimit}
              onChange={(e) => setCpuLimit(e.target.value)}
              className="w-full rounded border border-[#262C3D] bg-[#0D1017] px-2.5 py-1.5 text-xs font-mono text-white"
            />
          </div>
          <div>
            <label className="block text-[11px] text-[#8C96AA] mb-1">Memory Request</label>
            <input
              type="text"
              value={memoryRequest}
              onChange={(e) => setMemoryRequest(e.target.value)}
              className="w-full rounded border border-[#262C3D] bg-[#0D1017] px-2.5 py-1.5 text-xs font-mono text-white"
            />
          </div>
          <div>
            <label className="block text-[11px] text-[#8C96AA] mb-1">Memory Limit</label>
            <input
              type="text"
              value={memoryLimit}
              onChange={(e) => setMemoryLimit(e.target.value)}
              className="w-full rounded border border-[#262C3D] bg-[#0D1017] px-2.5 py-1.5 text-xs font-mono text-white"
            />
          </div>
          <div>
            <label className="block text-[11px] text-[#8C96AA] mb-1">NVIDIA GPUs</label>
            <input
              type="number"
              min={0}
              max={8}
              value={gpuCount}
              onChange={(e) => setGpuCount(Number(e.target.value) || 0)}
              className="w-full rounded border border-[#262C3D] bg-[#0D1017] px-2.5 py-1.5 text-xs font-mono text-white tabular-nums"
            />
          </div>
        </div>

        {/* Toggle Features */}
        <div className="flex flex-wrap items-center gap-4 text-xs text-[#C8D0E0] pt-1">
          <label className="flex items-center gap-1.5 cursor-pointer">
            <input type="checkbox" checked={enableService} onChange={(e) => setEnableService(e.target.checked)} />
            <span>Service</span>
          </label>
          <label className="flex items-center gap-1.5 cursor-pointer">
            <input type="checkbox" checked={enableIngress} onChange={(e) => setEnableIngress(e.target.checked)} />
            <span>Ingress + TLS</span>
          </label>
          <label className="flex items-center gap-1.5 cursor-pointer">
            <input type="checkbox" checked={enablePvc} onChange={(e) => setEnablePvc(e.target.checked)} />
            <span>PersistentVolumeClaim</span>
          </label>
          <label className="flex items-center gap-1.5 cursor-pointer">
            <input type="checkbox" checked={enableHpa} onChange={(e) => setEnableHpa(e.target.checked)} />
            <span>HPA Autoscaling</span>
          </label>
          <label className="flex items-center gap-1.5 cursor-pointer">
            <input type="checkbox" checked={enableProbes} onChange={(e) => setEnableProbes(e.target.checked)} />
            <span>Health Probes</span>
          </label>
          <label className="flex items-center gap-1.5 cursor-pointer">
            <input type="checkbox" checked={enablePdb} onChange={(e) => setEnablePdb(e.target.checked)} />
            <span>PodDisruptionBudget</span>
          </label>
          <label className="flex items-center gap-1.5 cursor-pointer">
            <input type="checkbox" checked={runAsNonRoot} onChange={(e) => setRunAsNonRoot(e.target.checked)} />
            <span>runAsNonRoot</span>
          </label>
          <label className="flex items-center gap-1.5 cursor-pointer">
            <input type="checkbox" checked={readOnlyRootFs} onChange={(e) => setReadOnlyRootFs(e.target.checked)} />
            <span>readOnlyRootFilesystem</span>
          </label>
        </div>

        {/* Sub-panels for toggled options */}
        {(enableIngress || enablePvc || enableHpa || enableService) && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 rounded border border-[#232836] bg-[#0D1017] p-3">
            {enableService && (
              <div className="space-y-1.5">
                <div className="text-[11px] font-semibold text-[#38C6F4]">Service Settings</div>
                <div className="flex gap-2">
                  <select
                    value={serviceType}
                    onChange={(e) => setServiceType(e.target.value)}
                    className="flex-1 rounded border border-[#262C3D] bg-[#141822] px-2 py-1 text-xs text-white"
                  >
                    <option value="ClusterIP">ClusterIP</option>
                    <option value="NodePort">NodePort</option>
                    <option value="LoadBalancer">LoadBalancer</option>
                  </select>
                  <input
                    type="number"
                    value={servicePort}
                    onChange={(e) => setServicePort(Number(e.target.value) || 80)}
                    className="w-20 rounded border border-[#262C3D] bg-[#141822] px-2 py-1 text-xs font-mono text-white"
                  />
                </div>
              </div>
            )}
            {enableIngress && (
              <div className="space-y-1.5">
                <div className="text-[11px] font-semibold text-[#38C6F4]">Ingress & TLS</div>
                <input
                  type="text"
                  value={ingressHost}
                  onChange={(e) => setIngressHost(e.target.value)}
                  placeholder="app.example.com"
                  className="w-full rounded border border-[#262C3D] bg-[#141822] px-2 py-1 text-xs font-mono text-white"
                />
                <input
                  type="text"
                  value={ingressTlsSecret}
                  onChange={(e) => setIngressTlsSecret(e.target.value)}
                  placeholder="TLS Secret name (optional)"
                  className="w-full rounded border border-[#262C3D] bg-[#141822] px-2 py-1 text-xs font-mono text-white"
                />
              </div>
            )}
            {enablePvc && (
              <div className="space-y-1.5">
                <div className="text-[11px] font-semibold text-[#38C6F4]">Storage (PVC)</div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={pvcSize}
                    onChange={(e) => setPvcSize(e.target.value)}
                    placeholder="10Gi"
                    className="w-24 rounded border border-[#262C3D] bg-[#141822] px-2 py-1 text-xs font-mono text-white"
                  />
                  <input
                    type="text"
                    value={pvcMountPath}
                    onChange={(e) => setPvcMountPath(e.target.value)}
                    placeholder="/data"
                    className="flex-1 rounded border border-[#262C3D] bg-[#141822] px-2 py-1 text-xs font-mono text-white"
                  />
                </div>
                <input
                  type="text"
                  value={storageClassName}
                  onChange={(e) => setStorageClassName(e.target.value)}
                  placeholder="StorageClassName (optional)"
                  className="w-full rounded border border-[#262C3D] bg-[#141822] px-2 py-1 text-xs font-mono text-white"
                />
              </div>
            )}
            {enableHpa && (
              <div className="space-y-1.5">
                <div className="text-[11px] font-semibold text-[#38C6F4]">HPA Min / Max / CPU%</div>
                <div className="grid grid-cols-3 gap-1.5">
                  <input
                    type="number"
                    min={1}
                    value={hpaMin}
                    onChange={(e) => setHpaMin(Number(e.target.value) || 1)}
                    className="rounded border border-[#262C3D] bg-[#141822] px-2 py-1 text-xs font-mono text-white"
                  />
                  <input
                    type="number"
                    min={1}
                    value={hpaMax}
                    onChange={(e) => setHpaMax(Number(e.target.value) || 2)}
                    className="rounded border border-[#262C3D] bg-[#141822] px-2 py-1 text-xs font-mono text-white"
                  />
                  <input
                    type="number"
                    min={10}
                    max={95}
                    value={hpaCpu}
                    onChange={(e) => setHpaCpu(Number(e.target.value) || 75)}
                    className="rounded border border-[#262C3D] bg-[#141822] px-2 py-1 text-xs font-mono text-white"
                  />
                </div>
              </div>
            )}
            {enableProbes && (
              <div className="space-y-1.5">
                <div className="text-[11px] font-semibold text-[#38C6F4]">HTTP Probes</div>
                <div className="grid grid-cols-2 gap-1.5">
                  <input
                    type="text"
                    value={livenessPath}
                    onChange={(e) => setLivenessPath(e.target.value)}
                    placeholder="/healthz"
                    className="rounded border border-[#262C3D] bg-[#141822] px-2 py-1 text-xs font-mono text-white"
                  />
                  <input
                    type="text"
                    value={readinessPath}
                    onChange={(e) => setReadinessPath(e.target.value)}
                    placeholder="/ready"
                    className="rounded border border-[#262C3D] bg-[#141822] px-2 py-1 text-xs font-mono text-white"
                  />
                </div>
              </div>
            )}
          </div>
        )}

        {/* ConfigMap & SecretRefs */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div className="rounded border border-[#232836] bg-[#0D1017] p-3 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold text-white">ConfigMap Keys</span>
              <button
                type="button"
                onClick={() => setConfigVars((p) => [...p, { key: '', value: '' }])}
                className="inline-flex items-center gap-1 text-[11px] text-[#38C6F4] hover:underline cursor-pointer"
              >
                <Plus className="w-3 h-3" /> Add Config
              </button>
            </div>
            {configVars.map((cv, i) => (
              <div key={i} className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={cv.key}
                  onChange={(e) =>
                    setConfigVars((p) => p.map((x, idx) => (idx === i ? { ...x, key: e.target.value } : x)))
                  }
                  placeholder="ENV_KEY"
                  className="flex-1 rounded border border-[#262C3D] bg-[#141822] px-2 py-1 text-xs font-mono text-white"
                />
                <input
                  type="text"
                  value={cv.value}
                  onChange={(e) =>
                    setConfigVars((p) => p.map((x, idx) => (idx === i ? { ...x, value: e.target.value } : x)))
                  }
                  placeholder="value"
                  className="flex-1 rounded border border-[#262C3D] bg-[#141822] px-2 py-1 text-xs font-mono text-white"
                />
                <button
                  type="button"
                  onClick={() => setConfigVars((p) => p.filter((_, idx) => idx !== i))}
                  className="p-1 text-[#8C96AA] hover:text-rose-400 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>

          <div className="rounded border border-[#232836] bg-[#0D1017] p-3 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold text-white">Secret References (SecretKeyRef)</span>
              <button
                type="button"
                onClick={() =>
                  setSecretRefs((p) => [...p, { name: 'DB_PASSWORD', secretName: '', secretKey: 'password' }])
                }
                className="inline-flex items-center gap-1 text-[11px] text-[#38C6F4] hover:underline cursor-pointer"
              >
                <Plus className="w-3 h-3" /> Add SecretRef
              </button>
            </div>
            {secretRefs.map((sr, i) => (
              <div key={i} className="grid grid-cols-12 gap-1 items-center">
                <input
                  type="text"
                  value={sr.name}
                  onChange={(e) =>
                    setSecretRefs((p) => p.map((x, idx) => (idx === i ? { ...x, name: e.target.value } : x)))
                  }
                  placeholder="ENV_VAR"
                  className="col-span-4 rounded border border-[#262C3D] bg-[#141822] px-2 py-1 text-xs font-mono text-white"
                />
                <input
                  type="text"
                  value={sr.secretName}
                  onChange={(e) =>
                    setSecretRefs((p) => p.map((x, idx) => (idx === i ? { ...x, secretName: e.target.value } : x)))
                  }
                  placeholder="k8s-secret"
                  className="col-span-4 rounded border border-[#262C3D] bg-[#141822] px-2 py-1 text-xs font-mono text-white"
                />
                <input
                  type="text"
                  value={sr.secretKey}
                  onChange={(e) =>
                    setSecretRefs((p) => p.map((x, idx) => (idx === i ? { ...x, secretKey: e.target.value } : x)))
                  }
                  placeholder="key"
                  className="col-span-3 rounded border border-[#262C3D] bg-[#141822] px-2 py-1 text-xs font-mono text-white"
                />
                <button
                  type="button"
                  onClick={() => setSecretRefs((p) => p.filter((_, idx) => idx !== i))}
                  className="col-span-1 p-1 text-[#8C96AA] hover:text-rose-400 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
            <div className="pt-1">
              <input
                type="text"
                value={imagePullSecretName}
                onChange={(e) => setImagePullSecretName(e.target.value)}
                placeholder="ImagePullSecret Name (optional)"
                className="w-full rounded border border-[#262C3D] bg-[#141822] px-2 py-1 text-xs font-mono text-white"
              />
            </div>
          </div>
        </div>

        {/* Git Target & Actions */}
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 pt-2 border-t border-[#232836]">
          <div>
            <label className="block text-[11px] text-[#8C96AA] mb-1">Target Git Repository</label>
            <select
              value={repoId}
              onChange={(e) => setRepoId(e.target.value)}
              className="w-full rounded border border-[#262C3D] bg-[#0D1017] px-2.5 py-1.5 text-xs text-white"
            >
              {gitRepos.length === 0 && <option value="">No Git repository registered</option>}
              {gitRepos.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] text-[#8C96AA] mb-1">Branch</label>
            <input
              type="text"
              value={branch}
              onChange={(e) => setBranch(e.target.value)}
              className="w-full rounded border border-[#262C3D] bg-[#0D1017] px-2.5 py-1.5 text-xs font-mono text-white"
            />
          </div>
          <div>
            <label className="block text-[11px] text-[#8C96AA] mb-1">Directory Path</label>
            <input
              type="text"
              value={basePath}
              onChange={(e) => setBasePath(e.target.value)}
              placeholder={`apps/${appName || 'service'}`}
              className="w-full rounded border border-[#262C3D] bg-[#0D1017] px-2.5 py-1.5 text-xs font-mono text-white"
            />
          </div>
          <div>
            <label className="block text-[11px] text-[#8C96AA] mb-1">Commit Mode</label>
            <select
              value={commitMode}
              onChange={(e) => setCommitMode(e.target.value as 'DirectCommit' | 'PullRequest')}
              className="w-full rounded border border-[#262C3D] bg-[#0D1017] px-2.5 py-1.5 text-xs text-white"
            >
              <option value="PullRequest">Open Pull Request</option>
              <option value="DirectCommit">Direct Commit to Branch</option>
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void handleGeneratePreview()}
              disabled={generating}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-[#2A3144] bg-[#181D29] hover:bg-[#1F2738] text-xs font-medium text-[#38C6F4] cursor-pointer disabled:opacity-50"
            >
              {generating ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileCode2 className="w-3.5 h-3.5" />}
              <span>Generate & Preview Manifests</span>
            </button>
            <button
              type="button"
              onClick={() => void handleCommitToGit()}
              disabled={committing || !repoId}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold text-white cursor-pointer disabled:opacity-50"
            >
              {committing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <GitPullRequest className="w-3.5 h-3.5" />}
              <span>{commitMode === 'PullRequest' ? 'Commit & Open PR' : 'Commit to Git Repo'}</span>
            </button>
          </div>

          {commitResult && (
            <div className="inline-flex items-center gap-1.5 text-xs text-emerald-300">
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>
                {commitResult.pr_url
                  ? `PR created: ${commitResult.pr_url}`
                  : `Committed (${commitResult.commit_sha?.slice(0, 7) || 'ok'})`}
              </span>
            </div>
          )}
        </div>

        {errorMsg && (
          <div className="rounded border border-rose-500/40 bg-rose-950/20 px-3 py-2 text-xs text-rose-200 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {warnings.length > 0 && (
          <div className="rounded border border-amber-500/30 bg-amber-950/20 px-3 py-2 text-xs text-amber-200 space-y-0.5">
            {warnings.map((w, idx) => (
              <div key={idx} className="flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                <span>{w}</span>
              </div>
            ))}
          </div>
        )}

        {generatedFiles.length > 0 && (
          <div className="max-h-72 overflow-y-auto rounded border border-[#232836] bg-[#0B0E14] p-3 space-y-3">
            {generatedFiles.map((f) => (
              <div key={f.path}>
                <div className="text-[11px] font-mono text-[#38C6F4] mb-1">{f.path}</div>
                <pre className="text-[11px] font-mono text-[#CBD3E4] overflow-x-auto leading-4">
                  {f.content}
                </pre>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
