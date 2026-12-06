import React, { useCallback, useEffect, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowDownRight, ArrowUpRight, GitBranch, History, Loader2 } from 'lucide-react';
import { apiRequest } from '../../services/apiClient';
import { SonarHistoryResponse } from './types';
import { formatIsoDateTime, formatMetricValue, formatQualityGateLabel } from './utils';

interface SonarHistoryViewProps {
  pipelineId: string;
  branchName: string;
  stepKey?: string;
  selectedBuildNumber: number | null;
  onSelectBuildNumber: (buildNum: number) => void;
}

function DeltaPill({
  value,
  suffix = '',
  invertGood = false,
}: {
  value: number | null | undefined;
  suffix?: string;
  invertGood?: boolean;
}) {
  if (value === null || value === undefined) {
    return <span className="text-xs font-mono text-[#6B768C]">N/A</span>;
  }
  if (value === 0) {
    return <span className="text-xs font-mono text-[#9BA5BA]">0{suffix}</span>;
  }
  const positive = value > 0;
  const good = invertGood ? !positive : positive;
  return (
    <span
      className={`inline-flex items-center gap-0.5 text-xs font-mono font-semibold ${
        good ? 'text-emerald-400' : 'text-rose-400'
      }`}
    >
      {positive ? (
        <ArrowUpRight className="w-3.5 h-3.5" />
      ) : (
        <ArrowDownRight className="w-3.5 h-3.5" />
      )}
      <span>
        {positive ? `+${value}` : value}
        {suffix}
      </span>
    </span>
  );
}

export const SonarHistoryView: React.FC<SonarHistoryViewProps> = ({
  pipelineId,
  branchName,
  stepKey,
  selectedBuildNumber,
  onSelectBuildNumber,
}) => {
  const [loading, setLoading] = useState(false);
  const [history, setHistory] = useState<SonarHistoryResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadHistory = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ branch: branchName, limit: '30' });
      if (stepKey) params.set('step_key', stepKey);
      const res = await apiRequest<SonarHistoryResponse>(
        `/api/pipelines/${pipelineId}/sonarqube/history?${params.toString()}`
      );
      setHistory(res);
    } catch (err: any) {
      setError(err?.detail || err?.message || 'Failed to load branch SonarQube history.');
    } finally {
      setLoading(false);
    }
  }, [pipelineId, branchName, stepKey]);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  if (loading) {
    return (
      <div className="rounded-xl border border-[#232836] bg-[#121620] p-10 flex items-center justify-center gap-2 text-xs text-[#8C96AA]">
        <Loader2 className="w-4 h-4 animate-spin text-[#38C6F4]" />
        <span>Loading historical trends for branch {branchName}...</span>
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-5 text-xs text-rose-300">
        {error}
      </div>
    );
  }

  const series = history?.series || [];
  const chartData = series.map((pt) => ({
    ...pt,
    label: `#${pt.build_number}`,
  }));
  const comp = history?.comparison;

  if (series.length === 0) {
    return (
      <div className="rounded-xl border border-[#232836] bg-[#121620] p-10 text-center space-y-2">
        <History className="w-6 h-6 text-[#38C6F4] mx-auto" />
        <p className="text-xs text-[#8C96AA]">
          No recorded SonarQube analyses yet for branch "{branchName}". Select or refresh builds that executed a SonarQube scan to populate branch trends.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Scope & Comparison Strip */}
      <div className="rounded-xl border border-[#232836] bg-[#121620] p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-xs text-[#C8D0E0]">
          <GitBranch className="w-4 h-4 text-[#38C6F4]" />
          <span>
            Historical Trends Scoped Exclusively to Branch{' '}
            <strong className="text-white font-mono">{branchName}</strong>
          </span>
        </div>
        {comp && (
          <span className="text-[11px] font-mono text-[#8C96AA]">
            Comparing Build #{comp.current_build} vs Build #{comp.previous_build}
          </span>
        )}
      </div>

      {/* Build-over-previous comparison cards */}
      {comp && (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          <div className="rounded-lg border border-[#232836] bg-[#121620] p-3">
            <div className="text-[11px] text-[#7B859C]">Coverage Delta</div>
            <div className="mt-1">
              <DeltaPill value={comp.coverage_delta} suffix="%" />
            </div>
          </div>
          <div className="rounded-lg border border-[#232836] bg-[#121620] p-3">
            <div className="text-[11px] text-[#7B859C]">Bugs Delta</div>
            <div className="mt-1">
              <DeltaPill value={comp.bugs_delta} invertGood />
            </div>
          </div>
          <div className="rounded-lg border border-[#232836] bg-[#121620] p-3">
            <div className="text-[11px] text-[#7B859C]">Vulnerabilities Delta</div>
            <div className="mt-1">
              <DeltaPill value={comp.vulnerabilities_delta} invertGood />
            </div>
          </div>
          <div className="rounded-lg border border-[#232836] bg-[#121620] p-3">
            <div className="text-[11px] text-[#7B859C]">Code Smells Delta</div>
            <div className="mt-1">
              <DeltaPill value={comp.code_smells_delta} invertGood />
            </div>
          </div>
          <div className="rounded-lg border border-[#232836] bg-[#121620] p-3">
            <div className="text-[11px] text-[#7B859C]">Duplications Delta</div>
            <div className="mt-1">
              <DeltaPill value={comp.duplications_delta} suffix="%" invertGood />
            </div>
          </div>
          <div className="rounded-lg border border-[#232836] bg-[#121620] p-3">
            <div className="text-[11px] text-[#7B859C]">Tech Debt Delta</div>
            <div className="mt-1">
              <DeltaPill value={comp.technical_debt_delta_min} suffix="m" invertGood />
            </div>
          </div>
        </div>
      )}

      {/* Trend Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-xl border border-[#232836] bg-[#121620] p-4 space-y-3">
          <h4 className="text-xs font-semibold text-white">
            Coverage & Duplications Trend (%)
          </h4>
          <div className="h-60">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={chartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1E2534" />
                <XAxis dataKey="label" stroke="#7B859C" fontSize={11} />
                <YAxis stroke="#7B859C" fontSize={11} domain={[0, 100]} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#0E121A',
                    borderColor: '#263147',
                    fontSize: '12px',
                    color: '#FFFFFF',
                  }}
                />
                <Legend wrapperStyle={{ fontSize: '11px' }} />
                <Line
                  type="monotone"
                  dataKey="coverage"
                  name="Coverage %"
                  stroke="#34d399"
                  strokeWidth={2}
                  dot={{ r: 3 }}
                  connectNulls
                />
                <Line
                  type="monotone"
                  dataKey="duplicated_lines_density"
                  name="Duplicated %"
                  stroke="#818cf8"
                  strokeWidth={2}
                  dot={{ r: 3 }}
                  connectNulls
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-xl border border-[#232836] bg-[#121620] p-4 space-y-3">
          <h4 className="text-xs font-semibold text-white">
            Bugs, Vulnerabilities & Code Smells Trend
          </h4>
          <div className="h-60">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1E2534" />
                <XAxis dataKey="label" stroke="#7B859C" fontSize={11} />
                <YAxis stroke="#7B859C" fontSize={11} allowDecimals={false} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#0E121A',
                    borderColor: '#263147',
                    fontSize: '12px',
                    color: '#FFFFFF',
                  }}
                />
                <Legend wrapperStyle={{ fontSize: '11px' }} />
                <Bar dataKey="bugs" name="Bugs" fill="#fbbf24" radius={[2, 2, 0, 0]} />
                <Bar
                  dataKey="vulnerabilities"
                  name="Vulnerabilities"
                  fill="#fb7185"
                  radius={[2, 2, 0, 0]}
                />
                <Bar dataKey="code_smells" name="Code Smells" fill="#38c6f4" radius={[2, 2, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Historical Comparison Table */}
      <div className="rounded-xl border border-[#232836] bg-[#121620] overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="border-b border-[#1E2332] bg-[#151A26] text-[11px] uppercase tracking-wider text-[#7B859C]">
              <th className="px-4 py-3 font-semibold">Build Number</th>
              <th className="px-4 py-3 font-semibold">Analysis Date</th>
              <th className="px-4 py-3 font-semibold">Quality Gate</th>
              <th className="px-4 py-3 font-semibold text-right">Bugs</th>
              <th className="px-4 py-3 font-semibold text-right">Vulnerabilities</th>
              <th className="px-4 py-3 font-semibold text-right">Code Smells</th>
              <th className="px-4 py-3 font-semibold text-right">Coverage</th>
              <th className="px-4 py-3 font-semibold text-right">Duplications</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#1A202D]">
            {[...series].reverse().map((row) => {
              const qg = formatQualityGateLabel(row.qg_status);
              const isSelected = selectedBuildNumber === row.build_number;
              return (
                <tr
                  key={`${row.build_number}-${row.step_key}`}
                  onClick={() => onSelectBuildNumber(row.build_number)}
                  className={`cursor-pointer transition-colors ${
                    isSelected ? 'bg-[#0278D5]/15' : 'hover:bg-[#161B28]'
                  }`}
                >
                  <td className="px-4 py-3 font-mono font-semibold text-white whitespace-nowrap">
                    #{row.build_number}
                  </td>
                  <td className="px-4 py-3 font-mono text-[#9BA5BA] whitespace-nowrap">
                    {formatIsoDateTime(row.analyzed_at)}
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap">
                    <span
                      className={`px-2 py-0.5 rounded border text-[11px] font-semibold ${
                        qg.tone === 'emerald'
                          ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30'
                          : qg.tone === 'rose'
                          ? 'bg-rose-500/15 text-rose-400 border-rose-500/30'
                          : qg.tone === 'amber'
                          ? 'bg-amber-500/15 text-amber-400 border-amber-500/30'
                          : 'bg-[#181E2C] text-[#9BA5BA] border-[#263147]'
                      }`}
                    >
                      {qg.label}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-amber-400 tabular-nums">
                    {formatMetricValue(row.bugs)}
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-rose-400 tabular-nums">
                    {formatMetricValue(row.vulnerabilities)}
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-[#38C6F4] tabular-nums">
                    {formatMetricValue(row.code_smells)}
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-emerald-400 tabular-nums">
                    {formatMetricValue(row.coverage, '%', 1)}
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-[#C8D0E0] tabular-nums">
                    {formatMetricValue(row.duplicated_lines_density, '%', 1)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
};
