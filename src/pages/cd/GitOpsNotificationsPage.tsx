import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  Bell,
  CheckCircle2,
  Loader2,
  Mail,
  Plus,
  RefreshCw,
  RotateCw,
  Send,
  Trash2,
  Webhook,
  X,
  XCircle,
} from 'lucide-react';
import { Layout } from '../../components/Layout';
import { useGitOps } from '../../context/GitOpsContext';
import { useApp } from '../../context/AppContext';
import { cdApi } from '../../services/gitops/cdApi';
import { CDNotificationConfig, CDNotificationDelivery } from '../../types/gitops';
import { formatTimestamp } from '../../utils/formatters';

const AVAILABLE_EVENTS = [
  'sync.started',
  'sync.succeeded',
  'sync.failed',
  'health.degraded',
  'drift.detected',
  'approval.requested',
  'approval.decided',
  'promotion.completed',
  'rollback.triggered',
];

export const GitOpsNotificationsPage: React.FC = () => {
  const navigate = useNavigate();
  const { addToast } = useApp();
  const { gitops } = useGitOps();

  const [configs, setConfigs] = useState<CDNotificationConfig[]>([]);
  const [deliveries, setDeliveries] = useState<CDNotificationDelivery[]>([]);
  const [loading, setLoading] = useState(true);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | undefined>(undefined);
  const [name, setName] = useState('');
  const [projectId, setProjectId] = useState(gitops.projects[0]?.id || 'default');
  const [channelType, setChannelType] = useState<'Email' | 'Slack' | 'Teams' | 'Webhook'>('Slack');
  const [endpointOrRecipients, setEndpointOrRecipients] = useState('');
  const [signingSecretOrToken, setSigningSecretOrToken] = useState('');
  const [selectedEvents, setSelectedEvents] = useState<string[]>([
    'sync.failed',
    'health.degraded',
    'approval.requested',
    'promotion.completed',
  ]);
  const [enabled, setEnabled] = useState(true);
  const [saving, setSaving] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [cfgList, delList] = await Promise.all([
        cdApi.listNotifications(),
        cdApi.listNotificationDeliveries(),
      ]);
      setConfigs(cfgList || []);
      setDeliveries(delList || []);
    } catch (err: any) {
      addToast({
        type: 'error',
        title: 'Failed to Load Notifications',
        description: err?.message || 'Unable to load CD notification channels.',
      });
    } finally {
      setLoading(false);
    }
  }, [addToast]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const openCreateModal = () => {
    setEditingId(undefined);
    setName('');
    setProjectId(gitops.projects[0]?.id || 'default');
    setChannelType('Slack');
    setEndpointOrRecipients('');
    setSigningSecretOrToken('');
    setSelectedEvents(['sync.failed', 'health.degraded', 'approval.requested', 'promotion.completed']);
    setEnabled(true);
    setModalOpen(true);
  };

  const openEditModal = (cfg: CDNotificationConfig) => {
    setEditingId(cfg.id);
    setName(cfg.name);
    setProjectId(cfg.projectId);
    setChannelType(cfg.channelType);
    setEndpointOrRecipients(cfg.endpointOrRecipients);
    setSigningSecretOrToken('');
    setSelectedEvents(cfg.events || []);
    setEnabled(cfg.enabled);
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const saved = await cdApi.upsertNotification({
        id: editingId,
        projectId: projectId || 'default',
        name: name.trim(),
        channelType,
        endpointOrRecipients: endpointOrRecipients.trim(),
        signingSecretOrToken: signingSecretOrToken.trim() || undefined,
        events: selectedEvents,
        enabled,
      });
      setConfigs((prev) =>
        editingId ? prev.map((c) => (c.id === saved.id ? saved : c)) : [saved, ...prev]
      );
      setModalOpen(false);
      addToast({
        type: 'success',
        title: editingId ? 'Channel Updated' : 'Notification Channel Created',
        description: `${saved.name} (${saved.channelType})`,
      });
    } catch (err: any) {
      addToast({
        type: 'error',
        title: 'Save Failed',
        description: err?.message || 'Unable to save notification channel.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (cfg: CDNotificationConfig) => {
    try {
      await cdApi.deleteNotification(cfg.id);
      setConfigs((prev) => prev.filter((c) => c.id !== cfg.id));
      addToast({ type: 'info', title: 'Notification Channel Removed', description: cfg.name });
    } catch (err: any) {
      addToast({
        type: 'error',
        title: 'Delete Failed',
        description: err?.message || 'Unable to delete notification channel.',
      });
    }
  };

  const handleTest = async (cfg: CDNotificationConfig) => {
    try {
      const delivery = await cdApi.testNotification(cfg.id);
      setDeliveries((prev) => [delivery, ...prev]);
      addToast({
        type: delivery.status === 'Delivered' || delivery.status === 'Sent' ? 'success' : 'warning',
        title: `Test Delivery: ${delivery.status}`,
        description: delivery.errorMessage || `${cfg.name} (${delivery.httpStatus || 'dispatched'})`,
      });
    } catch (err: any) {
      addToast({
        type: 'error',
        title: 'Test Delivery Failed',
        description: err?.message || 'Unable to send test notification.',
      });
    }
  };

  const handleRetry = async (del: CDNotificationDelivery) => {
    try {
      const updated = await cdApi.retryNotificationDelivery(del.id);
      setDeliveries((prev) => prev.map((d) => (d.id === updated.id ? updated : d)));
      addToast({
        type: 'info',
        title: `Retry Status: ${updated.status}`,
        description: updated.errorMessage || `Attempt #${updated.attempts}`,
      });
    } catch (err: any) {
      addToast({
        type: 'error',
        title: 'Retry Failed',
        description: err?.message || 'Unable to retry delivery.',
      });
    }
  };

  const toggleEvent = (evt: string) => {
    setSelectedEvents((prev) =>
      prev.includes(evt) ? prev.filter((e) => e !== evt) : [...prev, evt]
    );
  };

  return (
    <Layout
      breadcrumbs={[{ label: 'CD (GitOps)', to: '/cd' }, { label: 'CD Notifications' }]}
      headerActions={
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => navigate('/cd')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[#283145] bg-[#151A26] hover:bg-[#1C2333] text-xs font-medium text-[#D5DAE6] cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Overview</span>
          </button>
          <button
            type="button"
            onClick={() => void loadData()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[#283145] bg-[#151A26] hover:bg-[#1C2333] text-xs font-medium text-[#D5DAE6] cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Refresh</span>
          </button>
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md bg-[#0278D5] hover:bg-[#008CEB] text-white text-xs font-semibold cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Channel</span>
          </button>
        </div>
      }
    >
      <div className="space-y-6">
        <div className="rounded-lg border border-[#232836] bg-[#121620] p-4">
          <h1 className="text-base font-bold text-white flex items-center gap-2">
            <Bell className="w-4 h-4 text-[#38C6F4]" />
            <span>GitOps Event Notifications & Webhook Delivery Log</span>
          </h1>
          <p className="text-xs text-[#9BA5BA] mt-0.5">
            Subscribe Slack, Microsoft Teams, HMAC-signed Webhooks, or SMTP Email recipients to real-time sync, drift, approval, and rollback events.
          </p>
        </div>

        {/* Configured Channels */}
        <div className="rounded-lg border border-[#232836] bg-[#121620] p-4 space-y-3">
          <h2 className="text-xs font-semibold text-white uppercase tracking-wider">
            Configured Channels ({configs.length})
          </h2>
          {loading ? (
            <div className="py-8 flex items-center justify-center gap-2 text-xs text-[#8C96AA]">
              <Loader2 className="w-4 h-4 animate-spin text-[#00ADE4]" />
              <span>Loading channels...</span>
            </div>
          ) : configs.length === 0 ? (
            <div className="py-8 text-center text-xs text-[#8C96AA]">
              No notification channels configured yet.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {configs.map((cfg) => (
                <div
                  key={cfg.id}
                  className="rounded border border-[#232836] bg-[#0E121B] p-4 space-y-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        {cfg.channelType === 'Email' ? (
                          <Mail className="w-3.5 h-3.5 text-[#38C6F4]" />
                        ) : (
                          <Webhook className="w-3.5 h-3.5 text-[#38C6F4]" />
                        )}
                        <span className="text-sm font-semibold text-white">{cfg.name}</span>
                        <span className="px-1.5 py-0.5 rounded bg-[#182032] text-[#38C6F4] text-[10px]">
                          {cfg.channelType}
                        </span>
                        <span
                          className={`px-1.5 py-0.5 rounded text-[10px] ${
                            cfg.enabled
                              ? 'bg-emerald-500/15 text-emerald-300'
                              : 'bg-slate-700/40 text-slate-400'
                          }`}
                        >
                          {cfg.enabled ? 'Enabled' : 'Disabled'}
                        </span>
                      </div>
                      <div className="text-[11px] font-mono text-[#9BA5BA] mt-1 break-all">
                        {cfg.endpointOrRecipients}
                      </div>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => void handleTest(cfg)}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[#283145] bg-[#151A26] hover:bg-[#1C2333] text-[11px] text-[#38C6F4] cursor-pointer"
                      >
                        <Send className="w-3 h-3" />
                        <span>Test</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditModal(cfg)}
                        className="px-2 py-1 rounded border border-[#283145] bg-[#151A26] hover:bg-[#1C2333] text-[11px] text-[#D5DAE6] cursor-pointer"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDelete(cfg)}
                        className="p-1 text-[#8C96AA] hover:text-rose-400 cursor-pointer"
                        title="Delete Channel"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {(cfg.events || []).map((ev) => (
                      <span
                        key={ev}
                        className="px-1.5 py-0.5 rounded bg-[#161B28] border border-[#232836] font-mono text-[10px] text-[#CBD3E4]"
                      >
                        {ev}
                      </span>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Delivery History */}
        <div className="rounded-lg border border-[#232836] bg-[#121620] overflow-hidden">
          <div className="px-4 py-3 border-b border-[#1E2434] flex items-center justify-between">
            <span className="text-xs font-semibold text-white">
              Delivery Attempts & Retries ({deliveries.length})
            </span>
          </div>
          {deliveries.length === 0 ? (
            <div className="py-8 text-center text-xs text-[#8C96AA]">
              No notification deliveries recorded yet.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[#1E2434] bg-[#0E121B] text-[11px] uppercase tracking-wider text-[#7B859C]">
                    <th className="py-2.5 px-4">Event</th>
                    <th className="py-2.5 px-4">Target</th>
                    <th className="py-2.5 px-4">Status / HTTP</th>
                    <th className="py-2.5 px-4">Attempts</th>
                    <th className="py-2.5 px-4">Error / Notes</th>
                    <th className="py-2.5 px-4">Last Attempt</th>
                    <th className="py-2.5 px-4 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1E2332]">
                  {deliveries.map((del) => {
                    const ok = del.status === 'Delivered' || del.status === 'Sent';
                    return (
                      <tr key={del.id} className="hover:bg-[#171C29]/60">
                        <td className="py-2.5 px-4 font-mono text-[11px] text-[#38C6F4]">
                          {del.eventType}
                        </td>
                        <td className="py-2.5 px-4 text-white">{del.targetResource}</td>
                        <td className="py-2.5 px-4">
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium ${
                              ok
                                ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                                : 'bg-rose-500/15 text-rose-300 border border-rose-500/30'
                            }`}
                          >
                            {ok ? <CheckCircle2 className="w-3 h-3" /> : <XCircle className="w-3 h-3" />}
                            <span>
                              {del.status}
                              {del.httpStatus ? ` (${del.httpStatus})` : ''}
                            </span>
                          </span>
                        </td>
                        <td className="py-2.5 px-4 tabular-nums text-[#C8D0E0]">{del.attempts}</td>
                        <td className="py-2.5 px-4 text-[11px] text-rose-300 max-w-xs truncate">
                          {del.errorMessage || '—'}
                        </td>
                        <td className="py-2.5 px-4 text-[11px] text-[#7B859C]">
                          {formatTimestamp(del.lastAttemptAt)}
                        </td>
                        <td className="py-2.5 px-4 text-right">
                          {!ok && (
                            <button
                              type="button"
                              onClick={() => void handleRetry(del)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#283145] bg-[#151A26] hover:bg-[#1C2333] text-[11px] text-[#38C6F4] cursor-pointer"
                            >
                              <RotateCw className="w-3 h-3" />
                              <span>Retry</span>
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Add / Edit Channel Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 overflow-y-auto">
          <div className="w-full max-w-xl rounded-lg border border-[#252C3D] bg-[#10131B] shadow-2xl overflow-hidden my-auto">
            <div className="px-6 py-4 border-b border-[#232836] flex items-center justify-between">
              <h2 className="text-base font-bold text-white">
                {editingId ? 'Edit Notification Channel' : 'Create Notification Channel'}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1.5 rounded text-[#8C96AA] hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={(e) => void handleSave(e)} className="p-6 space-y-3 text-xs">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[#C8D0E0] mb-1">Channel Name *</label>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Prod Release Alerts"
                    className="w-full rounded border border-[#262C3D] bg-[#141822] px-3 py-2 text-white"
                  />
                </div>
                <div>
                  <label className="block text-[#C8D0E0] mb-1">Channel Type *</label>
                  <select
                    value={channelType}
                    onChange={(e) =>
                      setChannelType(e.target.value as 'Email' | 'Slack' | 'Teams' | 'Webhook')
                    }
                    className="w-full rounded border border-[#262C3D] bg-[#141822] px-3 py-2 text-white"
                  >
                    <option value="Slack">Slack Webhook</option>
                    <option value="Teams">Microsoft Teams</option>
                    <option value="Webhook">Generic Webhook (HMAC-SHA256)</option>
                    <option value="Email">Email (SMTP)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[#C8D0E0] mb-1">AppProject Scope</label>
                  <select
                    value={projectId}
                    onChange={(e) => setProjectId(e.target.value)}
                    className="w-full rounded border border-[#262C3D] bg-[#141822] px-3 py-2 text-white"
                  >
                    {gitops.projects.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                    <option value="default">default</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[#C8D0E0] mb-1">
                    {channelType === 'Email' ? 'Recipient Emails *' : 'Webhook URL *'}
                  </label>
                  <input
                    type="text"
                    required
                    value={endpointOrRecipients}
                    onChange={(e) => setEndpointOrRecipients(e.target.value)}
                    placeholder={
                      channelType === 'Email'
                        ? 'devops@company.com, sre@company.com'
                        : 'https://hooks.slack.com/services/...'
                    }
                    className="w-full rounded border border-[#262C3D] bg-[#141822] px-3 py-2 font-mono text-white"
                  />
                </div>
                <div className="md:col-span-2">
                  <label className="block text-[#C8D0E0] mb-1">
                    Signing Secret / Bearer Token (Write-only, Optional)
                  </label>
                  <input
                    type="password"
                    value={signingSecretOrToken}
                    onChange={(e) => setSigningSecretOrToken(e.target.value)}
                    placeholder={editingId ? 'Leave blank to keep existing secret' : 'Optional HMAC secret'}
                    className="w-full rounded border border-[#262C3D] bg-[#141822] px-3 py-2 text-white"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[#C8D0E0] mb-1.5">Subscribed CD Events</label>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {AVAILABLE_EVENTS.map((ev) => (
                    <label
                      key={ev}
                      className="flex items-center gap-2 rounded border border-[#232836] bg-[#0E121B] px-2.5 py-1.5 font-mono text-[11px] text-[#CBD3E4] cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={selectedEvents.includes(ev)}
                        onChange={() => toggleEvent(ev)}
                      />
                      <span>{ev}</span>
                    </label>
                  ))}
                </div>
              </div>

              <label className="flex items-center gap-2 text-[#CBD3E4] cursor-pointer">
                <input
                  type="checkbox"
                  checked={enabled}
                  onChange={(e) => setEnabled(e.target.checked)}
                />
                <span>Channel Enabled</span>
              </label>

              <div className="pt-3 border-t border-[#232836] flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-3.5 py-2 rounded border border-[#283044] bg-[#151A26] text-[#C8D0E0] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 rounded bg-[#0278D5] hover:bg-[#008CEB] font-semibold text-white cursor-pointer disabled:opacity-50"
                >
                  {saving ? 'Saving...' : 'Save Channel'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </Layout>
  );
};
