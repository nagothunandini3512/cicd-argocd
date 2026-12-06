import React from 'react';
import { BarChart3, FileCode2 } from 'lucide-react';
import { SonarBuildReport } from './types';
import { formatMetricValue, getRatingBadgeClasses } from './utils';

interface SonarMeasuresViewProps {
  report: SonarBuildReport;
}

function renderMeasureCell(val: string | number | null | undefined, mtype: string) {
  if (val === null || val === undefined || val === '') {
    return <span className="text-[#6B768C] font-mono">N/A</span>;
  }
  if (mtype === 'RATING') {
    return (
      <span
        className={`px-2 py-0.5 rounded border text-[11px] font-mono font-bold ${getRatingBadgeClasses(
          String(val)
        )}`}
      >
        {String(val)}
      </span>
    );
  }
  if (mtype === 'PERCENT') {
    return (
      <span className="font-mono text-white tabular-nums">
        {formatMetricValue(val, '%', 1)}
      </span>
    );
  }
  if (mtype === 'WORK_DUR') {
    return <span className="font-mono text-white">{String(val)}</span>;
  }
  return (
    <span className="font-mono text-white tabular-nums">
      {typeof val === 'number' ? val.toLocaleString() : String(val)}
    </span>
  );
}

export const SonarMeasuresView: React.FC<SonarMeasuresViewProps> = ({ report }) => {
  const groups = (report.measures?.groups || []).filter((g) => g.metrics.length > 0);
  const files = report.code_tree?.files || [];

  return (
    <div className="space-y-5">
      {groups.length === 0 ? (
        <div className="rounded-xl border border-[#232836] bg-[#121620] p-8 text-center text-xs text-[#8C96AA]">
          No detailed measures were captured for this build analysis.
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {groups.map((grp) => (
            <div
              key={grp.group}
              className="rounded-xl border border-[#232836] bg-[#121620] overflow-hidden"
            >
              <div className="px-4 py-3 border-b border-[#1E2332] bg-[#151A26] flex items-center gap-2">
                <BarChart3 className="w-4 h-4 text-[#38C6F4]" />
                <h4 className="text-xs font-semibold uppercase tracking-wider text-white">
                  {grp.group}
                </h4>
              </div>
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[#1A202D] text-[10px] uppercase tracking-wider text-[#7B859C]">
                    <th className="px-4 py-2 font-semibold">Metric</th>
                    <th className="px-4 py-2 font-semibold text-right">Overall Code</th>
                    <th className="px-4 py-2 font-semibold text-right">New Code</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1A202D]">
                  {grp.metrics.map((m) => (
                    <tr key={m.metric_key} className="hover:bg-[#161B28]">
                      <td className="px-4 py-2.5 text-[#D5DAE6]">{m.label}</td>
                      <td className="px-4 py-2.5 text-right">
                        {renderMeasureCell(m.overall_value, m.type)}
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        {renderMeasureCell(m.new_code_value, m.type)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
        </div>
      )}

      {files.length > 0 && (
        <div className="rounded-xl border border-[#232836] bg-[#121620] overflow-x-auto">
          <div className="px-4 py-3 border-b border-[#1E2332] bg-[#151A26] flex items-center justify-between">
            <div className="flex items-center gap-2">
              <FileCode2 className="w-4 h-4 text-[#38C6F4]" />
              <h4 className="text-xs font-semibold uppercase tracking-wider text-white">
                File-Level Measures
              </h4>
            </div>
            <span className="text-[11px] font-mono text-[#7B859C]">
              {files.length} file{files.length === 1 ? '' : 's'}
            </span>
          </div>
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-[#1E2332] text-[11px] uppercase tracking-wider text-[#7B859C]">
                <th className="px-4 py-2.5 font-semibold">File Path</th>
                <th className="px-4 py-2.5 font-semibold text-right">LOC</th>
                <th className="px-4 py-2.5 font-semibold text-right">Coverage</th>
                <th className="px-4 py-2.5 font-semibold text-right">Bugs</th>
                <th className="px-4 py-2.5 font-semibold text-right">Vulns</th>
                <th className="px-4 py-2.5 font-semibold text-right">Smells</th>
                <th className="px-4 py-2.5 font-semibold text-right">Dup %</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1A202D]">
              {files.map((f) => (
                <tr key={f.key} className="hover:bg-[#161B28]">
                  <td className="px-4 py-2.5 font-mono text-[#D5DAE6] max-w-[320px] truncate" title={f.path}>
                    {f.path}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono text-white tabular-nums">
                    {formatMetricValue(f.measures.ncloc)}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono text-emerald-400 tabular-nums">
                    {formatMetricValue(f.measures.coverage, '%', 1)}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono text-amber-400 tabular-nums">
                    {formatMetricValue(f.measures.bugs)}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono text-rose-400 tabular-nums">
                    {formatMetricValue(f.measures.vulnerabilities)}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono text-[#38C6F4] tabular-nums">
                    {formatMetricValue(f.measures.code_smells)}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono text-[#C8D0E0] tabular-nums">
                    {formatMetricValue(f.measures.duplicated_lines_density, '%', 1)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
