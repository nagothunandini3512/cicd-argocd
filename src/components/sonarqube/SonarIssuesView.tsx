import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  Code2,
  ExternalLink,
  FileCode2,
  Filter,
  Loader2,
  Search,
  X,
} from 'lucide-react';
import { apiRequest } from '../../services/apiClient';
import {
  SonarBuildReport,
  SonarIssueItem,
  SonarIssuesResponse,
  SonarRuleDetail,
  SonarSourceResponse,
} from './types';
import {
  extractPlainTextLine,
  getSeverityBadgeClasses,
  renderSafeSonarRichText,
} from './utils';

interface SonarIssuesViewProps {
  pipelineId: string;
  branchName: string;
  buildNumber: number;
  report: SonarBuildReport;
}

export const SonarIssuesView: React.FC<SonarIssuesViewProps> = ({
  pipelineId,
  branchName,
  buildNumber,
  report,
}) => {
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [severity, setSeverity] = useState('');
  const [issueType, setIssueType] = useState('');
  const [softwareQuality, setSoftwareQuality] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [filePathFilter, setFilePathFilter] = useState('');
  const [ruleFilter, setRuleFilter] = useState('');
  const [page, setPage] = useState(1);
  const pageSize = 20;

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<SonarIssuesResponse | null>(null);

  // Selected issue drawer state
  const [selectedIssue, setSelectedIssue] = useState<SonarIssueItem | null>(null);
  const [ruleDetail, setRuleDetail] = useState<SonarRuleDetail | null>(null);
  const [loadingRule, setLoadingRule] = useState(false);
  const [sourceLines, setSourceLines] = useState<Array<{ line: number; code: string }>>([]);
  const [sourceError, setSourceError] = useState<string | null>(null);
  const [loadingSource, setLoadingSource] = useState(false);

  useEffect(() => {
    const t = window.setTimeout(() => {
      setDebouncedSearch(search.trim());
      setPage(1);
    }, 250);
    return () => window.clearTimeout(t);
  }, [search]);

  useEffect(() => {
    setPage(1);
    setSelectedIssue(null);
  }, [buildNumber, report.step_key, branchName]);

  const fetchIssues = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      params.set('branch', branchName);
      if (report.step_key) params.set('step_key', report.step_key);
      params.set('page', String(page));
      params.set('page_size', String(pageSize));
      if (debouncedSearch) params.set('q', debouncedSearch);
      if (severity) params.set('severity', severity);
      if (issueType) params.set('issue_type', issueType);
      if (softwareQuality) params.set('software_quality', softwareQuality);
      if (statusFilter) params.set('status', statusFilter);
      if (filePathFilter.trim()) params.set('file_path', filePathFilter.trim());
      if (ruleFilter) params.set('rule', ruleFilter);

      const res = await apiRequest<SonarIssuesResponse>(
        `/api/pipelines/${pipelineId}/builds/${buildNumber}/sonarqube/issues?${params.toString()}`
      );
      setData(res);
    } catch (err: any) {
      setError(err?.detail || err?.message || 'Failed to load issues for this build.');
    } finally {
      setLoading(false);
    }
  }, [
    pipelineId,
    buildNumber,
    branchName,
    report.step_key,
    page,
    debouncedSearch,
    severity,
    issueType,
    softwareQuality,
    statusFilter,
    filePathFilter,
    ruleFilter,
  ]);

  useEffect(() => {
    void fetchIssues();
  }, [fetchIssues]);

  const handleOpenIssue = async (issue: SonarIssueItem) => {
    setSelectedIssue(issue);
    setRuleDetail(issue.rule_details || data?.rules_cache?.[issue.rule] || null);
    setSourceLines([]);
    setSourceError(null);

    if (!issue.rule_details && !data?.rules_cache?.[issue.rule] && issue.rule) {
      setLoadingRule(true);
      try {
        const params = new URLSearchParams({ branch: branchName });
        if (report.step_key) params.set('step_key', report.step_key);
        const rd = await apiRequest<SonarRuleDetail>(
          `/api/pipelines/${pipelineId}/builds/${buildNumber}/sonarqube/rules/${encodeURIComponent(
            issue.rule
          )}?${params.toString()}`
        );
        setRuleDetail(rd);
      } catch {
        // Rule description optional if instance unreachable
      } finally {
        setLoadingRule(false);
      }
    }

    if (issue.component) {
      setLoadingSource(true);
      try {
        const targetLine = issue.line || 1;
        const fromLine = Math.max(1, targetLine - 8);
        const toLine = targetLine + 10;
        const params = new URLSearchParams({
          branch: branchName,
          component_key: issue.component,
          from_line: String(fromLine),
          to_line: String(toLine),
        });
        if (report.step_key) params.set('step_key', report.step_key);
        const src = await apiRequest<SonarSourceResponse>(
          `/api/pipelines/${pipelineId}/builds/${buildNumber}/sonarqube/source?${params.toString()}`
        );
        if (!src.available) {
          setSourceError(src.error || 'Code snippet unavailable or not authorized.');
        } else {
          const parsed = (src.sources || []).map((entry) => {
            if (Array.isArray(entry)) {
              return { line: Number(entry[0]), code: extractPlainTextLine(String(entry[1] || '')) };
            }
            return { line: Number(entry.line), code: extractPlainTextLine(String(entry.code || '')) };
          });
          setSourceLines(parsed);
        }
      } catch (err: any) {
        setSourceError(err?.detail || 'Unable to load code snippet from SonarQube.');
      } finally {
        setLoadingSource(false);
      }
    }
  };

  const resetFilters = () => {
    setSearch('');
    setSeverity('');
    setIssueType('');
    setSoftwareQuality('');
    setStatusFilter('');
    setFilePathFilter('');
    setRuleFilter('');
    setPage(1);
  };

  if (data && data.available === false) {
    return (
      <div className="rounded-xl border border-[#232836] bg-[#121620] p-8 text-center space-y-2">
        <AlertCircle className="w-6 h-6 text-amber-400 mx-auto" />
        <h4 className="text-sm font-semibold text-white">
          {data.unavailable_reason || 'SonarQube analysis results are not available for this historical build.'}
        </h4>
        <p className="text-xs text-[#8C96AA] max-w-lg mx-auto">
          Issue-level records cannot be reconstructed once SonarQube overwrites its active branch analysis unless captured at build time.
        </p>
      </div>
    );
  }

  const facets = data?.facets || {
    severities: [],
    types: [],
    software_qualities: [],
    statuses: [],
    rules: [],
  };
  const items = data?.items || [];
  const total = data?.total || 0;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  const rootCauseSection = ruleDetail?.descriptionSections?.find(
    (s) => s.key === 'root_cause' || s.key === 'introduction'
  );
  const remediationSection = ruleDetail?.descriptionSections?.find(
    (s) => s.key === 'how_to_fix'
  );

  return (
    <div className="space-y-4">
      {/* Filters Toolbar */}
      <div className="rounded-xl border border-[#232836] bg-[#121620] p-4 space-y-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="w-3.5 h-3.5 text-[#7B859C] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search issue message, file path, or rule..."
              className="w-full pl-8 pr-3 py-1.5 rounded-md bg-[#0B0D12] border border-[#283044] focus:border-[#00ADE4] focus:outline-none text-xs text-white"
            />
          </div>

          <input
            type="text"
            value={filePathFilter}
            onChange={(e) => {
              setFilePathFilter(e.target.value);
              setPage(1);
            }}
            placeholder="Filter file path..."
            className="w-44 px-2.5 py-1.5 rounded-md bg-[#0B0D12] border border-[#283044] focus:border-[#00ADE4] focus:outline-none text-xs text-white font-mono"
          />

          <button
            type="button"
            onClick={resetFilters}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-[#283044] bg-[#161B26] hover:bg-[#1E2535] text-xs text-[#C8D0E0] cursor-pointer"
          >
            <Filter className="w-3 h-3" />
            <span>Reset</span>
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          <select
            value={severity}
            onChange={(e) => {
              setSeverity(e.target.value);
              setPage(1);
            }}
            className="px-2.5 py-1.5 rounded-md bg-[#0B0D12] border border-[#283044] text-xs text-white"
          >
            <option value="">All Severities</option>
            {facets.severities.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>

          <select
            value={issueType}
            onChange={(e) => {
              setIssueType(e.target.value);
              setPage(1);
            }}
            className="px-2.5 py-1.5 rounded-md bg-[#0B0D12] border border-[#283044] text-xs text-white"
          >
            <option value="">All Issue Types</option>
            {facets.types.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>

          <select
            value={softwareQuality}
            onChange={(e) => {
              setSoftwareQuality(e.target.value);
              setPage(1);
            }}
            className="px-2.5 py-1.5 rounded-md bg-[#0B0D12] border border-[#283044] text-xs text-white"
          >
            <option value="">All Software Qualities</option>
            {facets.software_qualities.map((sq) => (
              <option key={sq} value={sq}>
                {sq}
              </option>
            ))}
          </select>

          <select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
            className="px-2.5 py-1.5 rounded-md bg-[#0B0D12] border border-[#283044] text-xs text-white"
          >
            <option value="">All Statuses</option>
            {facets.statuses.map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>
        </div>

        {facets.rules.length > 0 && (
          <div className="flex items-center gap-2">
            <span className="text-[11px] text-[#7B859C]">Rule:</span>
            <select
              value={ruleFilter}
              onChange={(e) => {
                setRuleFilter(e.target.value);
                setPage(1);
              }}
              className="max-w-xs px-2.5 py-1 rounded-md bg-[#0B0D12] border border-[#283044] text-xs text-white font-mono"
            >
              <option value="">All Rules ({facets.rules.length})</option>
              {facets.rules.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
            <span className="ml-auto text-xs font-mono text-[#8C96AA]">
              {total.toLocaleString()} issue{total === 1 ? '' : 's'}
            </span>
          </div>
        )}
      </div>

      {error && (
        <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-300">
          {error}
        </div>
      )}

      {/* Issues Table */}
      <div className="rounded-xl border border-[#232836] bg-[#121620] overflow-x-auto">
        {loading ? (
          <div className="p-10 flex items-center justify-center gap-2 text-xs text-[#8C96AA]">
            <Loader2 className="w-4 h-4 animate-spin text-[#38C6F4]" />
            <span>Loading issues for build #{buildNumber}...</span>
          </div>
        ) : items.length === 0 ? (
          <div className="p-10 text-center text-xs text-[#8C96AA]">
            No matching issues found for build #{buildNumber}.
          </div>
        ) : (
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#1E2332] bg-[#151A26] text-[11px] uppercase tracking-wider text-[#7B859C]">
                <th className="px-4 py-3 font-semibold">Issue</th>
                <th className="px-4 py-3 font-semibold">Severity</th>
                <th className="px-4 py-3 font-semibold">Type / Quality</th>
                <th className="px-4 py-3 font-semibold">File & Line</th>
                <th className="px-4 py-3 font-semibold">Rule</th>
                <th className="px-4 py-3 font-semibold">Status</th>
                <th className="px-4 py-3 font-semibold text-right">Effort</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1A202D] text-xs">
              {items.map((issue) => (
                <tr
                  key={issue.issue_key}
                  onClick={() => void handleOpenIssue(issue)}
                  className="hover:bg-[#161B28] transition-colors cursor-pointer"
                >
                  <td className="px-4 py-3 max-w-[340px]">
                    <div className="font-medium text-white line-clamp-2">{issue.message}</div>
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap">
                    <span
                      className={`px-2 py-0.5 rounded border text-[11px] font-mono font-semibold ${getSeverityBadgeClasses(
                        issue.severity
                      )}`}
                    >
                      {issue.severity || 'N/A'}
                    </span>
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap">
                    <div className="text-[#D5DAE6] font-medium">{issue.issue_type || 'N/A'}</div>
                    {issue.software_quality && (
                      <div className="text-[11px] font-mono text-[#38C6F4]">
                        {issue.software_quality}
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-3 font-mono text-[#9BA5BA] max-w-[260px]">
                    <div className="truncate" title={issue.file_path || ''}>
                      {issue.file_path || 'N/A'}
                      {issue.line ? `:${issue.line}` : ''}
                    </div>
                  </td>
                  <td className="px-4 py-3 font-mono text-[#38C6F4] whitespace-nowrap">
                    {issue.rule}
                  </td>
                  <td className="px-4 py-3 font-mono text-[#C8D0E0] whitespace-nowrap">
                    {issue.status || 'OPEN'}
                  </td>
                  <td className="px-4 py-3 font-mono text-[#9BA5BA] text-right whitespace-nowrap">
                    {issue.effort || issue.debt || 'N/A'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        {/* Pagination */}
        {total > pageSize && (
          <div className="px-4 py-3 border-t border-[#1E2332] flex items-center justify-between text-xs text-[#8C96AA]">
            <span>
              Page {page} of {totalPages} ({total.toLocaleString()} total)
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#283044] bg-[#161B26] disabled:opacity-40 text-white cursor-pointer"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                <span>Prev</span>
              </button>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#283044] bg-[#161B26] disabled:opacity-40 text-white cursor-pointer"
              >
                <span>Next</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Issue Details Slide-Over Drawer */}
      {selectedIssue && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/60 backdrop-blur-[1px]">
          <div className="w-full max-w-2xl bg-[#0F131C] border-l border-[#232836] h-full flex flex-col shadow-2xl">
            <div className="px-5 py-4 border-b border-[#232836] flex items-start justify-between gap-4 bg-[#121620]">
              <div className="space-y-1.5 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`px-2 py-0.5 rounded border text-[11px] font-mono font-semibold ${getSeverityBadgeClasses(
                      selectedIssue.severity
                    )}`}
                  >
                    {selectedIssue.severity || 'INFO'}
                  </span>
                  <span className="px-2 py-0.5 rounded bg-[#161D2C] border border-[#263147] text-[11px] text-[#D5DAE6]">
                    {selectedIssue.issue_type}
                  </span>
                  {selectedIssue.software_quality && (
                    <span className="px-2 py-0.5 rounded bg-sky-500/10 border border-sky-500/30 text-[11px] font-mono text-[#38C6F4]">
                      {selectedIssue.software_quality}
                    </span>
                  )}
                  <span className="text-[11px] font-mono text-[#8C96AA]">
                    {selectedIssue.status}
                  </span>
                </div>
                <h3 className="text-sm font-semibold text-white leading-snug">
                  {selectedIssue.message}
                </h3>
                <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono text-[#9BA5BA]">
                  <span className="inline-flex items-center gap-1">
                    <FileCode2 className="w-3.5 h-3.5 text-[#38C6F4]" />
                    <span>
                      {selectedIssue.file_path || 'N/A'}
                      {selectedIssue.line ? `:${selectedIssue.line}` : ''}
                    </span>
                  </span>
                  <span>Rule: {selectedIssue.rule}</span>
                  <span>Effort: {selectedIssue.effort || selectedIssue.debt || 'N/A'}</span>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setSelectedIssue(null)}
                className="p-1.5 rounded-md border border-[#283044] bg-[#161B26] text-[#9BA5BA] hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-5">
              {/* Code Snippet */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-white flex items-center gap-1.5">
                    <Code2 className="w-3.5 h-3.5 text-[#38C6F4]" />
                    <span>Affected Code Snippet</span>
                  </h4>
                  {selectedIssue.sonarqube_url && (
                    <a
                      href={selectedIssue.sonarqube_url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-xs text-[#38C6F4] hover:underline"
                    >
                      <span>Open in SonarQube</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                </div>

                {loadingSource ? (
                  <div className="p-4 rounded-lg border border-[#232836] bg-[#0B0D12] text-xs text-[#8C96AA] flex items-center gap-2">
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Fetching source context...</span>
                  </div>
                ) : sourceLines.length > 0 ? (
                  <div className="rounded-lg border border-[#232836] bg-[#090C12] overflow-x-auto font-mono text-[11px]">
                    {sourceLines.map((ln) => {
                      const isTarget = selectedIssue.line === ln.line;
                      return (
                        <div
                          key={ln.line}
                          className={`flex items-start px-3 py-0.5 ${
                            isTarget ? 'bg-rose-500/15 border-l-2 border-rose-400' : ''
                          }`}
                        >
                          <span className="w-10 shrink-0 text-right pr-3 text-[#6B768C] select-none tabular-nums">
                            {ln.line}
                          </span>
                          <pre className="text-[#D5DAE6] whitespace-pre">{ln.code}</pre>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="p-3 rounded-lg border border-[#232836] bg-[#0B0D12] text-xs text-[#8C96AA]">
                    {sourceError || 'Code snippet not available for this component.'}
                  </div>
                )}
              </div>

              {/* Rule Description, Why Raised & Remediation */}
              <div className="space-y-3">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-white">
                  Rule Details {ruleDetail?.name ? `— ${ruleDetail.name}` : ''}
                </h4>
                {loadingRule ? (
                  <div className="p-4 rounded-lg border border-[#232836] bg-[#121620] text-xs text-[#8C96AA] flex items-center gap-2">
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Loading rule documentation...</span>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {rootCauseSection && (
                      <div className="rounded-lg border border-[#232836] bg-[#121620] p-4 space-y-1.5">
                        <div className="text-xs font-semibold text-amber-300">
                          Why This Issue Is Raised
                        </div>
                        {renderSafeSonarRichText(rootCauseSection.content)}
                      </div>
                    )}

                    {remediationSection && (
                      <div className="rounded-lg border border-[#232836] bg-[#121620] p-4 space-y-1.5">
                        <div className="text-xs font-semibold text-emerald-300">
                          Recommended Remediation
                        </div>
                        {renderSafeSonarRichText(remediationSection.content)}
                      </div>
                    )}

                    {!rootCauseSection && !remediationSection && (
                      <div className="rounded-lg border border-[#232836] bg-[#121620] p-4">
                        {renderSafeSonarRichText(
                          ruleDetail?.htmlDesc ||
                            ruleDetail?.mdDesc ||
                            ruleDetail?.descriptionSections?.[0]?.content
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
