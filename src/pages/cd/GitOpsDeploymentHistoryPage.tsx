import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Clock, Loader2, RefreshCw, Search, X } from 'lucide-react';
import { Layout } from '../../components/Layout';
import { DataTable, DataTableColumn } from '../../components/DataTable';
import { DeploymentOutcomeIndicator } from '../../components/cd/GitOpsStatusBadge';
import { useGitOps } from '../../context/GitOpsContext';
import { cdApi } from '../../services/gitops/cdApi';
import { CDDeploymentEventItem, GitOpsDeploymentRecord } from '../../types/gitops';
import { formatDuration, formatTimestamp } from '../../utils/formatters';

type HistoryItem = GitOpsDeploymentRecord & {
  isExternalDrift?: boolean;
  failureSummary?: string;
  operationId?: string;
  previousRevision?: string;
};

export const GitOpsDeploymentHistoryPage: React.FC = () => {
  const navigate = useNavigate();
  const { gitops } = useGitOps();

  const [records, setRecords] = useState<HistoryItem[]>(gitops.deployments);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [envFilter, setEnvFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [triggerFilter, setTriggerFilter] = useState('all');

  // Event Timeline Drawer
  const [selectedRecord, setSelectedRecord] = useState<HistoryItem | null>(null);
  const [timelineEvents, setTimelineEvents] = useState<CDDeploymentEventItem[]>([]);
  const [loadingEvents, setLoadingEvents] = useState(false);

  const loadHistory = useCallback(async () => {
    setLoading(true);
    try {
      const res = await cdApi.listHistory({
        environmentId: envFilter !== 'all' ? envFilter : undefined,
        status: statusFilter !== 'all' ? statusFilter : undefined,
      });
      setRecords(res);
    } catch {
      setRecords(gitops.deployments);
    } finally {
      setLoading(false);
    }
  }, [envFilter, gitops.deployments, statusFilter]);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  const openTimeline = async (rec: HistoryItem) => {
    setSelectedRecord(rec);
    setTimelineEvents([]);
    setLoadingEvents(true);
    try {
      const events = await cdApi.listHistoryEvents(rec.id);
      setTimelineEvents(events);
    } catch {
      setTimelineEvents([]);
    } finally {
      setLoadingEvents(false);
    }
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return records.filter((d) => {
      if (envFilter !== 'all' && d.environmentId !== envFilter) return false;
      if (statusFilter !== 'all' && d.status !== statusFilter) return false;
      if (triggerFilter !== 'all' && d.triggerSource !== triggerFilter) return false;
      if (!q) return true;
      return (
        d.applicationName.toLowerCase().includes(q) ||
        (d.clusterName || '').toLowerCase().includes(q) ||
        (d.revision || '').toLowerCase().includes(q) ||
        (d.actor || '').toLowerCase().includes(q)
      );
    });
  }, [envFilter, records, search, statusFilter, triggerFilter]);

  const columns: DataTableColumn<HistoryItem>[] = [
    {
      key: 'app',
      header: 'Application',
      sortable: true,
      sortValue: (d) => d.applicationName,
      render: (d) => (
        <div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                navigate(`/cd/applications/${d.applicationId}`);
              }}
              className="font-semibold text-white hover:text-[#38C6F4] cursor-pointer"
            >
              {d.applicationName}
            </button>
            {d.isExternalDrift && (
              <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 text-[10px] font-medium">
                External Drift
              </span>
            )}
          </div>
          <div className="text-[11px] font-mono text-[#8C96AA]">
            {d.clusterName} / {d.namespace}
          </div>
          {d.failureSummary && (
            <div className="text-[11px] text-rose-300 mt-0.5 max-w-xs truncate">
              {d.failureSummary}
            </div>
          )}
        </div>
      ),
    },
    {
      key: 'env',
      header: 'Environment',
      render: (d) => <span className="text-xs text-[#D5DAE6]">{d.environmentName || '—'}</span>,
    },
    {
      key: 'rev',
      header: 'Revision / Tag',
      render: (d) => (
        <div className="font-mono text-xs">
          <span className="text-[#38C6F4] tabular-nums">{d.revision}</span>
          {d.imageTag && <span className="text-[#8C96AA] ml-1.5">({d.imageTag})</span>}
        </div>
      ),
    },
    {
      key: 'trigger',
      header: 'Trigger Source',
      render: (d) => (
        <div>
          <div className="text-xs text-[#E6E9F0]">{d.triggerSource}</div>
          <div className="text-[11px] text-[#8C96AA]">{d.actor}</div>
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (d) => <DeploymentOutcomeIndicator status={d.status} />,
    },
    {
      key: 'duration',
      header: 'Duration',
      align: 'right',
      render: (d) => (
        <span className="font-mono text-xs text-[#C8D0E0] tabular-nums">
          {formatDuration(d.durationMs || 0)}
        </span>
      ),
    },
    {
      key: 'started',
      header: 'Timestamp',
      align: 'right',
      render: (d) => (
        <span className="font-mono text-[11px] text-[#8C96AA] tabular-nums">
          {formatTimestamp(d.startedAt)}
        </span>
      ),
    },
  ];

  return (
    <Layout
      breadcrumbs={[{ label: 'CD (GitOps)', to: '/cd' }, { label: 'Deployment History' }]}
      headerActions={
        <button
          type="button"
          onClick={() => void loadHistory()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[#283145] bg-[#151A26] hover:bg-[#1C2333] text-xs font-medium text-[#D5DAE6] cursor-pointer"
        >
          {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
          <span>Refresh</span>
        </button>
      }
    >
      <div className="space-y-5">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[#6B768C] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search app, cluster, revision, actor..."
              className="pl-9 pr-3 py-2 w-72 rounded-md border border-[#252C3D] bg-[#121620] text-xs text-white placeholder-[#6B768C]"
            />
          </div>

          <select
            value={envFilter}
            onChange={(e) => setEnvFilter(e.target.value)}
            className="rounded-md border border-[#252C3D] bg-[#121620] px-3 py-2 text-xs text-white"
          >
            <option value="all">All Environments</option>
            {gitops.environments.map((e) => (
              <option key={e.id} value={e.id}>
                {e.name}
              </option>
            ))}
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="rounded-md border border-[#252C3D] bg-[#121620] px-3 py-2 text-xs text-white"
          >
            <option value="all">All Statuses</option>
            <option value="Succeeded">Succeeded</option>
            <option value="InProgress">InProgress</option>
            <option value="Failed">Failed</option>
          </select>

          <select
            value={triggerFilter}
            onChange={(e) => setTriggerFilter(e.target.value)}
            className="rounded-md border border-[#252C3D] bg-[#121620] px-3 py-2 text-xs text-white"
          >
            <option value="all">All Triggers</option>
            <option value="Manual Sync">Manual Sync</option>
            <option value="Auto Sync">Auto Sync</option>
            <option value="CI-to-CD Trigger">CI-to-CD Trigger</option>
            <option value="Rollback">Rollback</option>
            <option value="ApplicationSet">ApplicationSet</option>
          </select>
        </div>

        <DataTable
          data={filtered}
          columns={columns}
          rowKey={(d) => d.id}
          onRowClick={(d) => void openTimeline(d)}
          emptyTitle="No deployments yet"
          emptyDescription="Deployment history and phase timelines will appear after your applications are synchronized."
        />
      </div>

      {/* Phase Timeline Drawer */}
      {selectedRecord && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/70">
          <div className="w-full max-w-xl bg-[#0D1017] border-l border-[#232836] h-full flex flex-col shadow-2xl">
            <div className="px-6 py-4 border-b border-[#232836] bg-[#141822] flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-white">
                  Deployment Timeline · {selectedRecord.applicationName}
                </h3>
                <p className="text-[11px] font-mono text-[#8C96AA] mt-0.5">
                  rev: {selectedRecord.revision} · {selectedRecord.triggerSource}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedRecord(null)}
                className="p-1.5 rounded text-[#8C96AA] hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-6 space-y-4">
              <div className="rounded border border-[#232836] bg-[#121620] p-4 text-xs space-y-1.5">
                <div className="flex justify-between">
                  <span className="text-[#8C96AA]">Outcome:</span>
                  <DeploymentOutcomeIndicator status={selectedRecord.status} />
                </div>
                <div className="flex justify-between">
                  <span className="text-[#8C96AA]">Actor:</span>
                  <span className="text-white">{selectedRecord.actor}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#8C96AA]">Cluster / Namespace:</span>
                  <span className="font-mono text-[#CBD3E4]">
                    {selectedRecord.clusterName} / {selectedRecord.namespace}
                  </span>
                </div>
                {selectedRecord.message && (
                  <div className="pt-2 border-t border-[#1E2332] text-[#CBD3E4]">
                    {selectedRecord.message}
                  </div>
                )}
              </div>

              <div className="space-y-2">
                <div className="text-xs font-semibold text-white flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-[#38C6F4]" />
                  <span>Phase Execution Events</span>
                </div>
                {loadingEvents ? (
                  <div className="py-6 flex items-center justify-center gap-2 text-xs text-[#8C96AA]">
                    <Loader2 className="w-4 h-4 animate-spin text-[#00ADE4]" /> Loading phase events...
                  </div>
                ) : timelineEvents.length === 0 ? (
                  <div className="rounded border border-[#232836] bg-[#121620] p-4 text-xs text-[#8C96AA]">
                    No granular phase events recorded for this deployment.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {timelineEvents.map((ev) => (
                      <div
                        key={ev.id}
                        className="rounded border border-[#232836] bg-[#121620] p-3 text-xs space-y-1"
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-semibold text-[#38C6F4]">
                            {ev.phase} · {ev.status}
                          </span>
                          <span className="text-[11px] font-mono text-[#7B859C]">
                            {formatTimestamp(ev.createdAt)}
                          </span>
                        </div>
                        <p className="text-[#D5DAE6]">{ev.message}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={() => {
                  const id = selectedRecord.applicationId;
                  setSelectedRecord(null);
                  navigate(`/cd/applications/${id}`);
                }}
                className="w-full py-2 rounded bg-[#0278D5] hover:bg-[#008CEB] text-xs font-semibold text-white cursor-pointer"
              >
                Open Application Details
              </button>
            </div>
          </div>
        </div>
      )}
    </Layout>
  );
};
