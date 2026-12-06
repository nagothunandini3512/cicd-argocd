import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  ChevronRight,
  Code2,
  Copy,
  Download,
  ExternalLink,
  Eye,
  FileCode2,
  Folder,
  FolderOpen,
  Globe,
  RefreshCw,
  Search,
  Settings,
  X,
} from 'lucide-react';
import { apiDownload, apiRequest } from '../services/apiClient';

export interface NexusBrowseRepository {
  name: string;
  format: string;
  type: string;
}

export interface NexusBrowseEntry {
  name: string;
  path: string;
  is_dir: boolean;
  last_modified?: string | null;
  size_bytes?: number | null;
  size_label?: string;
  description?: string;
  download_url?: string;
  asset_id?: string;
  sha1?: string;
  sha256?: string;
  content_type?: string;
}

export interface NexusBrowseResponse {
  connected: boolean;
  source: 'nexus_live_html' | 'nexus_rest_api' | 'workspace_snapshot';
  nexus_url: string;
  ui_url: string;
  repository: string;
  path: string;
  parent_path: string | null;
  repositories: NexusBrowseRepository[];
  entries: NexusBrowseEntry[];
  html_document: string;
  raw_html_available: boolean;
  raw_html_snippet: string | null;
  error?: string | null;
}

interface NexusFilePreviewResponse {
  filename: string;
  content_type: string;
  size_bytes: number;
  truncated: boolean;
  content: string;
}

export interface NexusRepositoryBrowserProps {
  initialRepository?: string;
  initialPath?: string;
  compact?: boolean;
  onError?: (message: string) => void;
}

type BrowserViewMode = 'directory' | 'html_iframe' | 'html_source';

const TEXT_PREVIEW_EXTS = [
  '.pom',
  '.xml',
  '.json',
  '.html',
  '.htm',
  '.sha1',
  '.sha256',
  '.sha512',
  '.md5',
  '.txt',
  '.md',
  '.yml',
  '.yaml',
  '.properties',
  '.module',
];

function isPreviewableFile(name: string): boolean {
  const lower = name.toLowerCase();
  return TEXT_PREVIEW_EXTS.some((ext) => lower.endsWith(ext));
}

function isHtmlFile(name: string): boolean {
  const lower = name.toLowerCase();
  return lower.endsWith('.html') || lower.endsWith('.htm');
}

export const NexusRepositoryBrowser: React.FC<NexusRepositoryBrowserProps> = ({
  initialRepository = '',
  initialPath = '',
  compact = false,
  onError,
}) => {
  const [repository, setRepository] = useState(initialRepository);
  const [currentPath, setCurrentPath] = useState(initialPath);
  const [filterText, setFilterText] = useState('');
  const [viewMode, setViewMode] = useState<BrowserViewMode>('directory');
  const [loading, setLoading] = useState(true);
  const [browseData, setBrowseData] = useState<NexusBrowseResponse | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewData, setPreviewData] = useState<NexusFilePreviewResponse | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [previewAsHtml, setPreviewAsHtml] = useState(false);

  const loadDirectory = useCallback(
    async (repo: string, path: string) => {
      setLoading(true);
      setLoadError(null);
      try {
        const params = new URLSearchParams();
        if (repo) params.set('repository', repo);
        if (path) params.set('path', path);
        const query = params.toString();
        const res = await apiRequest<NexusBrowseResponse>(
          `/api/artifacts/nexus/browse${query ? `?${query}` : ''}`
        );
        setBrowseData(res);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to browse Nexus repository.';
        setLoadError(msg);
        onError?.(msg);
      } finally {
        setLoading(false);
      }
    },
    [onError]
  );

  useEffect(() => {
    void loadDirectory(repository, currentPath);
  }, [repository, currentPath, loadDirectory]);

  useEffect(() => {
    if (initialRepository && !repository) {
      setRepository(initialRepository);
      setCurrentPath(initialPath || '');
    }
  }, [initialRepository, initialPath, repository]);

  const navigateTo = (nextRepo: string, nextPath: string) => {
    setFilterText('');
    setPreviewData(null);
    setPreviewError(null);
    setRepository(nextRepo);
    setCurrentPath(nextPath.replace(/^\/+|\/+$/g, ''));
  };

  const handleGoUp = () => {
    if (!repository) return;
    if (!currentPath) {
      navigateTo('', '');
      return;
    }
    const parts = currentPath.split('/').filter(Boolean);
    if (parts.length <= 1) {
      navigateTo(repository, '');
    } else {
      navigateTo(repository, parts.slice(0, -1).join('/'));
    }
  };

  const handleCopy = (key: string, value: string) => {
    navigator.clipboard.writeText(value);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1500);
  };

  const handleInspectFile = async (entry: NexusBrowseEntry) => {
    setPreviewLoading(true);
    setPreviewError(null);
    setPreviewAsHtml(isHtmlFile(entry.name));
    try {
      const params = new URLSearchParams();
      if (browseData?.repository || repository) {
        params.set('repository', browseData?.repository || repository);
      }
      if (entry.path) params.set('path', entry.path);
      if (entry.download_url) params.set('download_url', entry.download_url);
      const res = await apiRequest<NexusFilePreviewResponse>(
        `/api/artifacts/nexus/file-preview?${params.toString()}`
      );
      setPreviewData(res);
    } catch (err) {
      setPreviewError(
        err instanceof Error ? err.message : 'Unable to load artifact file preview from Nexus.'
      );
    } finally {
      setPreviewLoading(false);
    }
  };

  const handleDownloadEntry = async (entry: NexusBrowseEntry) => {
    try {
      const params = new URLSearchParams();
      if (entry.asset_id) {
        params.set('asset_id', entry.asset_id);
      } else {
        params.set('repository', browseData?.repository || repository);
        params.set('path', entry.path);
      }
      await apiDownload(`/api/artifacts/nexus/download?${params.toString()}`, entry.name);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to download artifact from Nexus.';
      setLoadError(msg);
      onError?.(msg);
    }
  };

  const breadcrumbs = useMemo(() => {
    const segs = currentPath ? currentPath.split('/').filter(Boolean) : [];
    return segs.map((label, idx) => ({
      label,
      path: segs.slice(0, idx + 1).join('/'),
    }));
  }, [currentPath]);

  const filteredEntries = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    const list = browseData?.entries || [];
    if (!q) return list;
    return list.filter(
      (e) =>
        e.name.toLowerCase().includes(q) ||
        (e.description || '').toLowerCase().includes(q) ||
        (e.sha1 || '').toLowerCase().includes(q)
    );
  }, [browseData?.entries, filterText]);

  const sourceLabel =
    browseData?.source === 'nexus_live_html'
      ? 'Live Nexus HTML'
      : browseData?.source === 'nexus_rest_api'
        ? 'Live Nexus REST'
        : 'Workspace Snapshot';

  return (
    <div className="space-y-3">
      {/* Control Toolbar */}
      <div className="rounded-xl border border-[#232836] bg-[#121620] p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex items-center gap-2">
              <Globe className="w-4 h-4 text-[#38C6F4]" />
              <span className="text-xs font-semibold text-white">
                Nexus Repository HTML Structure
              </span>
            </div>
            <span
              className={`px-2 py-0.5 rounded text-[11px] font-medium border ${
                browseData?.connected
                  ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'
                  : 'bg-amber-500/10 text-amber-300 border-amber-500/30'
              }`}
            >
              {sourceLabel}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Repository Picker */}
            <select
              value={repository}
              onChange={(e) => navigateTo(e.target.value, '')}
              aria-label="Select Nexus repository"
              className="px-2.5 py-1.5 rounded-md bg-[#0E121B] border border-[#252B3B] focus:border-[#00ADE4] focus:outline-none text-xs text-white font-mono"
            >
              <option value="">All Repositories</option>
              {(browseData?.repositories || []).map((r) => (
                <option key={r.name} value={r.name}>
                  {r.name} ({r.format})
                </option>
              ))}
            </select>

            {/* View Mode Toggle */}
            <div className="inline-flex rounded-md border border-[#252B3B] bg-[#0E121B] p-0.5">
              <button
                type="button"
                onClick={() => setViewMode('directory')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded text-[11px] font-medium cursor-pointer transition-colors ${
                  viewMode === 'directory'
                    ? 'bg-[#00ADE4]/20 text-[#38C6F4]'
                    : 'text-[#8C96AA] hover:text-white'
                }`}
              >
                <FolderOpen className="w-3 h-3" />
                Directory Tree
              </button>
              <button
                type="button"
                onClick={() => setViewMode('html_iframe')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded text-[11px] font-medium cursor-pointer transition-colors ${
                  viewMode === 'html_iframe'
                    ? 'bg-[#00ADE4]/20 text-[#38C6F4]'
                    : 'text-[#8C96AA] hover:text-white'
                }`}
              >
                <Eye className="w-3 h-3" />
                HTML Index View
              </button>
              <button
                type="button"
                onClick={() => setViewMode('html_source')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded text-[11px] font-medium cursor-pointer transition-colors ${
                  viewMode === 'html_source'
                    ? 'bg-[#00ADE4]/20 text-[#38C6F4]'
                    : 'text-[#8C96AA] hover:text-white'
                }`}
              >
                <Code2 className="w-3 h-3" />
                HTML Source
              </button>
            </div>

            <button
              type="button"
              onClick={() => void loadDirectory(repository, currentPath)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-[#181D2B] hover:bg-[#22293C] border border-[#252B3B] text-xs text-[#D5DAE6] cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>

            {browseData?.ui_url && (
              <a
                href={browseData.ui_url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-[#00ADE4]/15 hover:bg-[#00ADE4]/25 border border-[#00ADE4]/40 text-xs font-medium text-[#38C6F4]"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                Nexus UI
              </a>
            )}
          </div>
        </div>

        {/* Path Breadcrumbs + Filter */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#1D2332]">
          <div className="flex flex-wrap items-center gap-1 text-xs font-mono">
            <span className="text-[#6B768C] mr-1">Index of</span>
            <button
              type="button"
              onClick={() => navigateTo('', '')}
              className={`px-1.5 py-0.5 rounded hover:bg-[#1B2232] cursor-pointer ${
                !repository ? 'text-white font-semibold' : 'text-[#38C6F4]'
              }`}
            >
              /repository
            </button>
            {repository && (
              <>
                <ChevronRight className="w-3.5 h-3.5 text-[#586278]" />
                <button
                  type="button"
                  onClick={() => navigateTo(repository, '')}
                  className={`px-1.5 py-0.5 rounded hover:bg-[#1B2232] cursor-pointer ${
                    !currentPath ? 'text-white font-semibold' : 'text-[#38C6F4]'
                  }`}
                >
                  {repository}
                </button>
              </>
            )}
            {breadcrumbs.map((bc, idx) => (
              <React.Fragment key={bc.path}>
                <ChevronRight className="w-3.5 h-3.5 text-[#586278]" />
                <button
                  type="button"
                  onClick={() => navigateTo(repository, bc.path)}
                  className={`px-1.5 py-0.5 rounded hover:bg-[#1B2232] cursor-pointer ${
                    idx === breadcrumbs.length - 1 ? 'text-white font-semibold' : 'text-[#38C6F4]'
                  }`}
                >
                  {bc.label}
                </button>
              </React.Fragment>
            ))}
          </div>

          <div className="relative w-60">
            <Search className="w-3.5 h-3.5 text-[#6B768C] absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={filterText}
              onChange={(e) => setFilterText(e.target.value)}
              placeholder="Filter files or folders..."
              className="w-full pl-8 pr-2.5 py-1 rounded bg-[#0E121B] border border-[#252B3B] focus:border-[#00ADE4] focus:outline-none text-xs text-white"
            />
          </div>
        </div>
      </div>

      {/* Diagnostic Alert if Nexus is unreachable or unconfigured */}
      {(loadError || browseData?.error) && (
        <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-2.5 flex items-center justify-between gap-3 text-xs text-amber-200">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
            <span>{loadError || browseData?.error}</span>
          </div>
          <Link
            to="/connectors"
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#181D2B] hover:bg-[#22293C] border border-[#2B3347] text-[#38C6F4] shrink-0"
          >
            <Settings className="w-3 h-3" />
            Configure Nexus Connector
          </Link>
        </div>
      )}

      {!browseData?.nexus_url && !loading && (browseData?.entries?.length || 0) === 0 && (
        <div className="rounded-xl border border-[#232836] bg-[#121620] p-8 text-center space-y-2.5">
          <Globe className="w-6 h-6 text-[#38C6F4] mx-auto" />
          <div className="text-sm font-semibold text-white">
            No Nexus Repository Connected Yet
          </div>
          <p className="text-xs text-[#8C96AA] max-w-md mx-auto">
            Add a Nexus connector (or publish a build artifact) so this view can load live HTML
            directory indexes (<span className="font-mono text-[#38C6F4]">/service/rest/repository/browse/</span>) and
            inspect <span className="font-mono">.pom</span>, <span className="font-mono">.jar</span>, and checksums.
          </p>
          <div className="pt-1">
            <Link
              to="/connectors"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#00ADE4]/15 hover:bg-[#00ADE4]/25 border border-[#00ADE4]/40 text-xs font-semibold text-[#38C6F4]"
            >
              <Settings className="w-3.5 h-3.5" />
              Open Connectors
            </Link>
          </div>
        </div>
      )}

      {/* Main Content Area */}
      {viewMode === 'html_iframe' && browseData && (
        <div className="rounded-xl border border-[#232836] bg-[#0B0E15] overflow-hidden">
          <div className="px-4 py-2 border-b border-[#1E2332] bg-[#151A26] flex items-center justify-between text-[11px] text-[#8C96AA]">
            <span className="font-mono">
              Sandboxed Nexus HTML Index Preview —{' '}
              {repository ? `/repository/${repository}/${currentPath}` : '/repository'}
            </span>
            <span>{browseData.entries.length} entries</span>
          </div>
          <iframe
            title="Nexus Repository HTML Index"
            sandbox=""
            srcDoc={browseData.html_document}
            className={`w-full border-0 bg-[#0B0E15] ${compact ? 'h-[380px]' : 'h-[480px]'}`}
          />
        </div>
      )}

      {viewMode === 'html_source' && browseData && (
        <div className="rounded-xl border border-[#232836] bg-[#0B0E15] overflow-hidden">
          <div className="px-4 py-2 border-b border-[#1E2332] bg-[#151A26] flex items-center justify-between text-[11px]">
            <span className="font-mono text-[#8C96AA]">
              {browseData.raw_html_available
                ? 'Raw Nexus /service/rest/repository/browse HTML'
                : 'Generated Nexus Directory HTML Structure'}
            </span>
            <button
              type="button"
              onClick={() =>
                handleCopy('html-src', browseData.raw_html_snippet || browseData.html_document)
              }
              className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#1A2030] hover:bg-[#232B40] text-[#D5DAE6] border border-[#2A3248] cursor-pointer"
            >
              {copiedKey === 'html-src' ? (
                <>
                  <Check className="w-3 h-3 text-emerald-400" />
                  Copied
                </>
              ) : (
                <>
                  <Copy className="w-3 h-3" />
                  Copy HTML
                </>
              )}
            </button>
          </div>
          <pre
            className={`p-4 text-[11px] font-mono text-[#C8D0E0] overflow-auto ${
              compact ? 'max-h-[380px]' : 'max-h-[480px]'
            }`}
          >
            {browseData.raw_html_snippet || browseData.html_document}
          </pre>
        </div>
      )}

      {viewMode === 'directory' && (
        <div className="rounded-xl border border-[#232836] bg-[#121620] overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#1E2332] bg-[#151A26] text-[11px] uppercase tracking-wider text-[#7B859C]">
                <th className="px-4 py-2.5 font-semibold">Name</th>
                <th className="px-4 py-2.5 font-semibold">Last Modified</th>
                <th className="px-4 py-2.5 font-semibold text-right">Size</th>
                <th className="px-4 py-2.5 font-semibold">Description / Checksum</th>
                <th className="px-4 py-2.5 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1A202D] text-xs">
              {repository && (
                <tr
                  onClick={handleGoUp}
                  className="hover:bg-[#161B28] cursor-pointer transition-colors"
                >
                  <td className="px-4 py-2.5 font-mono text-[#38C6F4] flex items-center gap-2">
                    <ArrowLeft className="w-3.5 h-3.5" />
                    <span>Parent Directory (..)</span>
                  </td>
                  <td className="px-4 py-2.5 text-[#6B768C]">—</td>
                  <td className="px-4 py-2.5 text-right text-[#6B768C]">—</td>
                  <td className="px-4 py-2.5 text-[#6B768C]">Up one directory</td>
                  <td className="px-4 py-2.5 text-right text-[#6B768C]">—</td>
                </tr>
              )}

              {loading && (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-[#8C96AA]">
                    Loading Nexus HTML directory index...
                  </td>
                </tr>
              )}

              {!loading && filteredEntries.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-[#7B859C]">
                    No entries found in this Nexus directory path.
                  </td>
                </tr>
              )}

              {!loading &&
                filteredEntries.map((entry) => {
                  const canInspect = !entry.is_dir && isPreviewableFile(entry.name) && Boolean(browseData?.nexus_url);
                  const rowKey = `${entry.is_dir ? 'd' : 'f'}:${entry.path || entry.name}`;
                  return (
                    <tr
                      key={rowKey}
                      className="hover:bg-[#161B28] transition-colors"
                    >
                      <td className="px-4 py-2.5 font-mono whitespace-nowrap">
                        {entry.is_dir ? (
                          <button
                            type="button"
                            onClick={() =>
                              repository
                                ? navigateTo(repository, entry.path)
                                : navigateTo(entry.name, '')
                            }
                            className="inline-flex items-center gap-2 text-[#38C6F4] hover:underline font-medium cursor-pointer"
                          >
                            <Folder className="w-3.5 h-3.5 shrink-0" />
                            <span>{entry.name}/</span>
                          </button>
                        ) : (
                          <span className="inline-flex items-center gap-2 text-white">
                            <FileCode2 className="w-3.5 h-3.5 text-[#8C96AA] shrink-0" />
                            <span>{entry.name}</span>
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-[#8C96AA] whitespace-nowrap font-mono text-[11px]">
                        {entry.last_modified || '—'}
                      </td>
                      <td className="px-4 py-2.5 text-right text-[#9BA5BA] whitespace-nowrap font-mono tabular-nums">
                        {entry.is_dir ? '—' : entry.size_label || '—'}
                      </td>
                      <td className="px-4 py-2.5 text-[#7B859C] font-mono text-[11px] max-w-[260px] truncate">
                        {entry.sha1 ? `sha1: ${entry.sha1.slice(0, 16)}` : entry.description || '—'}
                      </td>
                      <td className="px-4 py-2.5 text-right whitespace-nowrap">
                        {entry.is_dir ? (
                          <button
                            type="button"
                            onClick={() =>
                              repository
                                ? navigateTo(repository, entry.path)
                                : navigateTo(entry.name, '')
                            }
                            className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#181D2B] hover:bg-[#22293C] text-[11px] text-[#38C6F4] border border-[#252B3B] cursor-pointer"
                          >
                            Open
                          </button>
                        ) : (
                          <div className="inline-flex items-center gap-1.5">
                            {canInspect && (
                              <button
                                type="button"
                                onClick={() => void handleInspectFile(entry)}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#00ADE4]/10 hover:bg-[#00ADE4]/20 text-[11px] text-[#38C6F4] border border-[#00ADE4]/35 cursor-pointer"
                              >
                                <Eye className="w-3 h-3" />
                                Inspect
                              </button>
                            )}
                            {Boolean(entry.asset_id || (browseData?.nexus_url && entry.path)) && (
                              <button
                                type="button"
                                onClick={() => void handleDownloadEntry(entry)}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#181D2B] hover:bg-[#22293C] text-[11px] text-[#38C6F4] border border-[#252B3B] cursor-pointer"
                              >
                                <Download className="w-3 h-3" />
                                Download
                              </button>
                            )}
                            {entry.download_url && (
                              <button
                                type="button"
                                onClick={() => handleCopy(rowKey, entry.download_url!)}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#181D2B] hover:bg-[#22293C] text-[11px] text-[#D5DAE6] border border-[#252B3B] cursor-pointer"
                              >
                                {copiedKey === rowKey ? (
                                  <>
                                    <Check className="w-3 h-3 text-emerald-400" />
                                    Copied
                                  </>
                                ) : (
                                  <>
                                    <Copy className="w-3 h-3" />
                                    URL
                                  </>
                                )}
                              </button>
                            )}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
            </tbody>
          </table>
        </div>
      )}

      {/* Inline File Preview Panel (.pom, .xml, .html, checksums) */}
      {(previewLoading || previewData || previewError) && (
        <div className="rounded-xl border border-[#253147] bg-[#0D1119] overflow-hidden">
          <div className="px-4 py-2.5 border-b border-[#1E2638] bg-[#141926] flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <FileCode2 className="w-4 h-4 text-[#38C6F4]" />
              <span className="text-xs font-mono font-semibold text-white">
                {previewData?.filename || 'Loading file preview...'}
              </span>
              {previewData && (
                <span className="text-[11px] font-mono text-[#7B859C]">
                  {previewData.content_type} · {previewData.size_bytes} B
                  {previewData.truncated ? ' (truncated to 256 KB)' : ''}
                </span>
              )}
            </div>
            <div className="flex items-center gap-2">
              {previewData && isHtmlFile(previewData.filename) && (
                <button
                  type="button"
                  onClick={() => setPreviewAsHtml((v) => !v)}
                  className="px-2 py-1 rounded bg-[#1A2132] hover:bg-[#242D44] border border-[#2B354D] text-[11px] text-[#38C6F4] cursor-pointer"
                >
                  {previewAsHtml ? 'Show Source' : 'Render HTML'}
                </button>
              )}
              {previewData && (
                <button
                  type="button"
                  onClick={() => handleCopy('file-preview', previewData.content)}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#1A2132] hover:bg-[#242D44] border border-[#2B354D] text-[11px] text-[#D5DAE6] cursor-pointer"
                >
                  {copiedKey === 'file-preview' ? (
                    <>
                      <Check className="w-3 h-3 text-emerald-400" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="w-3 h-3" />
                      Copy
                    </>
                  )}
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setPreviewData(null);
                  setPreviewError(null);
                }}
                aria-label="Close file preview"
                className="p-1 rounded hover:bg-[#1E2638] text-[#8C96AA] hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {previewLoading && (
            <div className="p-6 text-center text-xs text-[#8C96AA]">
              Fetching artifact file contents from Nexus...
            </div>
          )}

          {previewError && (
            <div className="p-4 text-xs text-red-300 bg-red-500/10">{previewError}</div>
          )}

          {previewData && !previewLoading && (
            previewAsHtml ? (
              <iframe
                title={`Preview ${previewData.filename}`}
                sandbox=""
                srcDoc={previewData.content}
                className="w-full h-[380px] border-0 bg-white"
              />
            ) : (
              <pre className="p-4 text-[11px] font-mono text-[#D5DAE6] overflow-auto max-h-[380px] whitespace-pre-wrap">
                {previewData.content}
              </pre>
            )
          )}
        </div>
      )}
    </div>
  );
};
