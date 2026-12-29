import { useState, useMemo } from 'react';
import { ChevronDown, ChevronUp, AlertTriangle, CheckCircle2, Info } from 'lucide-react';
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, ReferenceLine, Cell } from 'recharts';
import type { BloodParameter } from '../lib/types.ts';

interface BloodAnalysisViewProps {
  fileName: string;
  parameters: BloodParameter[];
  summary: string;
}

type FilterMode = 'all' | 'abnormal' | 'high' | 'low' | 'normal';

function RangeBar({ param }: { param: BloodParameter }) {
  if (param.numericValue === null || param.refMin === null || param.refMax === null || param.refMax <= param.refMin) {
    return <span className="text-xs text-[#647680] font-mono">—</span>;
  }
  const span = param.refMax - param.refMin;
  const domainMin = Math.max(0, param.refMin - span * 0.6);
  const domainMax = param.refMax + span * 0.6;
  const totalDomain = domainMax - domainMin;
  const normalStart = ((param.refMin - domainMin) / totalDomain) * 100;
  const normalWidth = ((param.refMax - param.refMin) / totalDomain) * 100;
  const markerPos = Math.max(2, Math.min(98, ((param.numericValue - domainMin) / totalDomain) * 100));

  const markerColor =
    param.status === 'high' ? '#B91C1C' : param.status === 'low' ? '#B45309' : '#15803D';

  return (
    <div className="w-28 h-2.5 bg-[#EEF2F4] rounded-full relative overflow-visible">
      <div
        className="absolute top-0 bottom-0 bg-[#DCFCE7] border border-[#86EFAC]/70 rounded-full"
        style={{ left: `${normalStart}%`, width: `${normalWidth}%` }}
      />
      <div
        className="absolute -top-0.5 w-3.5 h-3.5 rounded-full border-2 border-white shadow-sm -translate-x-1/2"
        style={{ left: `${markerPos}%`, backgroundColor: markerColor }}
        title={`${param.value} ${param.unit}`}
      />
    </div>
  );
}

export function BloodAnalysisView({ fileName, parameters, summary }: BloodAnalysisViewProps) {
  const [filter, setFilter] = useState<FilterMode>('all');
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [search, setSearch] = useState('');

  const counts = useMemo(() => {
    const high = parameters.filter((p) => p.status === 'high').length;
    const low = parameters.filter((p) => p.status === 'low').length;
    const normal = parameters.filter((p) => p.status === 'normal').length;
    return { all: parameters.length, abnormal: high + low, high, low, normal };
  }, [parameters]);

  const filtered = useMemo(() => {
    return parameters.filter((p) => {
      if (filter === 'abnormal' && p.status === 'normal') return false;
      if (filter === 'high' && p.status !== 'high') return false;
      if (filter === 'low' && p.status !== 'low') return false;
      if (filter === 'normal' && p.status !== 'normal') return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        return p.name.toLowerCase().includes(q) || p.category.toLowerCase().includes(q);
      }
      return true;
    });
  }, [parameters, filter, search]);

  const deviationChartData = useMemo(() => {
    return parameters
      .filter((p) => p.numericValue !== null && p.refMin !== null && p.refMax !== null && p.status !== 'normal')
      .map((p) => {
        const val = p.numericValue!;
        let pct = 0;
        if (p.status === 'high' && p.refMax && p.refMax > 0) {
          pct = Math.round(((val - p.refMax) / p.refMax) * 100);
        } else if (p.status === 'low' && p.refMin && p.refMin > 0) {
          pct = -Math.round(((p.refMin - val) / p.refMin) * 100);
        }
        return {
          name: p.name.length > 18 ? `${p.name.slice(0, 16)}…` : p.name,
          fullName: p.name,
          deviation: pct,
          status: p.status,
          reading: `${p.value} ${p.unit}`,
        };
      })
      .slice(0, 10);
  }, [parameters]);

  const toggleRow = (key: string) => {
    setExpanded((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  if (parameters.length === 0) {
    return (
      <div className="bg-white border border-[#DDE4E7] rounded-lg p-8">
        <div className="flex items-start gap-3">
          <Info className="w-5 h-5 text-[#647680] mt-0.5 shrink-0" />
          <div>
            <h2 className="text-base font-semibold text-[#0F1C22] mb-1">No legible blood parameters extracted</h2>
            <p className="text-sm text-[#475A63] leading-relaxed">
              {summary || 'The uploaded document did not contain readable laboratory test values. Try uploading a clearer PDF or high-resolution scan.'}
            </p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Top KPI summary row */}
      <div className="grid grid-cols-2 sm:grid-cols-4 border border-[#DDE4E7] rounded-lg bg-white divide-y sm:divide-y-0 sm:divide-x divide-[#DDE4E7]">
        <div className="p-5">
          <p className="text-xs font-medium text-[#647680] mb-1">Extracted Markers</p>
          <p className="text-2xl font-mono font-semibold text-[#0F1C22] tabular-nums">{counts.all}</p>
        </div>
        <div className="p-5">
          <p className="text-xs font-medium text-[#647680] mb-1">Within Range</p>
          <p className="text-2xl font-mono font-semibold text-[#15803D] tabular-nums">{counts.normal}</p>
        </div>
        <div className="p-5">
          <p className="text-xs font-medium text-[#647680] mb-1">Below Range</p>
          <p className="text-2xl font-mono font-semibold text-[#B45309] tabular-nums">{counts.low}</p>
        </div>
        <div className="p-5">
          <p className="text-xs font-medium text-[#647680] mb-1">Above Range</p>
          <p className="text-2xl font-mono font-semibold text-[#B91C1C] tabular-nums">{counts.high}</p>
        </div>
      </div>

      {/* Plain-language blood summary */}
      <div className="bg-white border border-[#DDE4E7] rounded-lg p-6">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
          <h2 className="text-base font-semibold text-[#0F1C22]">Blood Report Summary</h2>
          {fileName && <span className="text-xs font-mono text-[#647680]">{fileName}</span>}
        </div>
        <p className="text-sm text-[#475A63] leading-relaxed">{summary}</p>
      </div>

      {/* Deviation Chart when out-of-range markers exist */}
      {deviationChartData.length > 0 && (
        <div className="bg-white border border-[#DDE4E7] rounded-lg p-6">
          <h3 className="text-sm font-semibold text-[#0F1C22] mb-1">Out-of-Range Deviation (% from nearest bound)</h3>
          <p className="text-xs text-[#647680] mb-4">Positive values exceed the upper lab limit; negative values fall below the lower limit.</p>
          <div className="h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={deviationChartData} layout="vertical" margin={{ top: 4, right: 24, bottom: 4, left: 16 }}>
                <XAxis type="number" tickFormatter={(v) => `${v}%`} tick={{ fontSize: 11, fill: '#647680' }} />
                <YAxis type="category" dataKey="name" width={120} tick={{ fontSize: 11, fill: '#0F1C22' }} />
                <ReferenceLine x={0} stroke="#CBD5E1" />
                <Tooltip
                  formatter={(value: unknown) => [`${String(value)}%`, 'Deviation']}
                  contentStyle={{ fontSize: '12px', borderColor: '#DDE4E7', borderRadius: '6px' }}
                />
                <Bar dataKey="deviation" radius={[0, 3, 3, 0]} maxBarSize={18}>
                  {deviationChartData.map((entry, idx) => (
                    <Cell key={idx} fill={entry.status === 'high' ? '#B91C1C' : '#B45309'} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}

      {/* Filter bar + Structured table */}
      <div className="bg-white border border-[#DDE4E7] rounded-lg overflow-hidden">
        <div className="p-4 border-b border-[#DDE4E7] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-1 p-1 bg-[#EEF2F4] rounded-md overflow-x-auto">
            {([
              ['all', `All (${counts.all})`],
              ['abnormal', `Out of Range (${counts.abnormal})`],
              ['high', `High (${counts.high})`],
              ['low', `Low (${counts.low})`],
              ['normal', `Normal (${counts.normal})`],
            ] as [FilterMode, string][]).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setFilter(key)}
                className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  filter === key ? 'bg-white text-[#0F1C22] shadow-sm' : 'text-[#475A63] hover:text-[#0F1C22]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search marker..."
            className="px-3 py-1.5 text-xs bg-white border border-[#DDE4E7] rounded-md text-[#0F1C22] w-full sm:w-48 focus:outline-none focus:ring-2 focus:ring-[#0F766E]/30 focus:border-[#0F766E]"
          />
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#DDE4E7] bg-[#F6F8F9] text-xs font-medium text-[#647680]">
                <th className="py-3 px-4">Test Parameter</th>
                <th className="py-3 px-4 text-right">Value</th>
                <th className="py-3 px-4">Reference Range</th>
                <th className="py-3 px-4 hidden md:table-cell">Position</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 w-10"><span className="sr-only">Expand</span></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#DDE4E7]">
              {filtered.map((p, idx) => {
                const rowKey = `${p.name}-${idx}`;
                const isOpen = Boolean(expanded[rowKey]);
                const statusText = p.status === 'high' ? 'High' : p.status === 'low' ? 'Low' : 'Normal';
                const statusColor =
                  p.status === 'high' ? 'text-[#B91C1C]' : p.status === 'low' ? 'text-[#B45309]' : 'text-[#15803D]';
                const StatusIcon = p.status === 'normal' ? CheckCircle2 : AlertTriangle;

                return (
                  <tr
                    key={rowKey}
                    className="group hover:bg-[#F9FBFC] transition-colors cursor-pointer"
                    onClick={() => toggleRow(rowKey)}
                  >
                    <td className="py-3 px-4 align-top" colSpan={isOpen ? 6 : undefined}>
                      {isOpen ? (
                        <div className="space-y-3">
                          <div className="flex flex-wrap items-center justify-between gap-3">
                            <div>
                              <span className="text-sm font-semibold text-[#0F1C22]">{p.name}</span>
                              <span className="text-xs text-[#647680] ml-2">· {p.category}</span>
                            </div>
                            <div className="flex items-center gap-4">
                              <span className="text-sm font-mono font-semibold text-[#0F1C22] tabular-nums">
                                {p.value} <span className="text-xs font-normal text-[#647680]">{p.unit}</span>
                              </span>
                              <span className={`inline-flex items-center gap-1 text-xs font-semibold ${statusColor}`}>
                                <StatusIcon className="w-3.5 h-3.5" />
                                {statusText}
                              </span>
                              <ChevronUp className="w-4 h-4 text-[#647680]" />
                            </div>
                          </div>
                          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2 border-t border-[#EEF2F4] text-sm">
                            <div className="md:col-span-2">
                              <p className="text-xs font-medium text-[#647680] mb-1">Plain-language explanation</p>
                              <p className="text-[#475A63] leading-relaxed">{p.explanation}</p>
                            </div>
                            <div>
                              <p className="text-xs font-medium text-[#647680] mb-1">Reference & rule check</p>
                              <p className="text-xs font-mono text-[#0F1C22]">{p.referenceRange || 'Not stated'}</p>
                              <p className="text-xs text-[#475A63] mt-1">{p.deviationNote}</p>
                            </div>
                          </div>
                        </div>
                      ) : (
                        <>
                          <div className="text-sm font-medium text-[#0F1C22]">{p.name}</div>
                          <div className="text-xs text-[#647680]">{p.category}</div>
                        </>
                      )}
                    </td>
                    {!isOpen && (
                      <>
                        <td className="py-3 px-4 text-right align-top whitespace-nowrap">
                          <span className="text-sm font-mono font-semibold text-[#0F1C22] tabular-nums">{p.value}</span>
                          {p.unit && <span className="text-xs font-mono text-[#647680] ml-1">{p.unit}</span>}
                        </td>
                        <td className="py-3 px-4 align-top text-xs font-mono text-[#475A63] tabular-nums whitespace-nowrap">
                          {p.referenceRange || '—'}
                        </td>
                        <td className="py-3 px-4 align-top hidden md:table-cell">
                          <RangeBar param={p} />
                        </td>
                        <td className="py-3 px-4 align-top whitespace-nowrap">
                          <span className={`inline-flex items-center gap-1 text-xs font-semibold ${statusColor}`}>
                            <StatusIcon className="w-3.5 h-3.5" />
                            {statusText}
                          </span>
                          {p.reviewPriority === 'urgent' && (
                            <span className="block text-[11px] text-[#B91C1C] mt-0.5">Prompt review</span>
                          )}
                        </td>
                        <td className="py-3 px-4 align-top text-right">
                          <ChevronDown className="w-4 h-4 text-[#647680] inline" />
                        </td>
                      </>
                    )}
                  </tr>
                );
              })}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-sm text-[#647680]">
                    No parameters match the current filter.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
