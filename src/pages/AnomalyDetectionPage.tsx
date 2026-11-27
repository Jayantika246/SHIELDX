import React, { useState } from 'react';
import { AiAssistantPanel } from '../components/AiAssistantPanel';
import { BarComparisonChart } from '../components/Charts';
import type {
  AnomalyDetectorMetrics,
  AnomalyEventResult,
  SimulatedObjectSummary,
  SimulationSummary,
} from '../types/shieldx';

export const AnomalyDetectionPage: React.FC<{
  simulation: SimulationSummary | null;
  objects: SimulatedObjectSummary[];
  anomalies: AnomalyEventResult[];
  detectorMetrics: AnomalyDetectorMetrics;
  geminiConfigured: boolean;
}> = ({ simulation, objects, anomalies, detectorMetrics, geminiConfigured }) => {
  const [filterMode, setFilterMode] = useState<'all' | 'anomalous'>('all');
  const [selectedIdx, setSelectedIdx] = useState(0);

  const objectMap = new Map<string, SimulatedObjectSummary>();
  for (const o of objects) objectMap.set(o.id, o);

  const filtered = filterMode === 'anomalous' ? anomalies.filter((a) => a.isAnomalous) : anomalies;
  const activeEvent = filtered[selectedIdx] ?? filtered[0] ?? null;

  const flaggedCount = anomalies.filter((a) => a.isAnomalous).length;
  const criticalCount = anomalies.filter((a) => a.severity === 'critical').length;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-display font-semibold text-white tracking-tight">
            Unsupervised Anomaly Detection
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            Isolation Forest scoring across sliding kinematic windows. Statistical anomalies indicate unusual motion relative to baseline—not hostile intent.
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-[#0B1530] border border-[#1A294B] rounded-lg">
          <button
            type="button"
            onClick={() => {
              setFilterMode('all');
              setSelectedIdx(0);
            }}
            className={`px-3 py-1.5 text-xs rounded transition-colors cursor-pointer ${
              filterMode === 'all' ? 'bg-[#168BFF] text-white' : 'text-slate-400 hover:text-white'
            }`}
          >
            All Windows ({anomalies.length})
          </button>
          <button
            type="button"
            onClick={() => {
              setFilterMode('anomalous');
              setSelectedIdx(0);
            }}
            className={`px-3 py-1.5 text-xs rounded transition-colors cursor-pointer ${
              filterMode === 'anomalous' ? 'bg-amber-500/25 text-amber-300' : 'text-slate-400 hover:text-white'
            }`}
          >
            Anomalous Only ({flaggedCount})
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-[#0B1530] border border-[#1A294B] rounded-lg p-4">
          <div className="text-xs text-slate-400">Calibrated Threshold</div>
          <div className="text-xl font-mono font-semibold text-white mt-1 tabular-nums">
            {detectorMetrics.threshold.toFixed(4)}
          </div>
          <div className="text-[11px] font-mono text-slate-500 mt-0.5">95th pct nominal</div>
        </div>

        <div className="bg-[#0B1530] border border-[#1A294B] rounded-lg p-4">
          <div className="text-xs text-slate-400">Flagged Windows</div>
          <div className="text-xl font-mono font-semibold text-amber-400 mt-1 tabular-nums">
            {flaggedCount}
          </div>
          <div className="text-[11px] font-mono text-slate-500 mt-0.5">Out of {anomalies.length} evaluated</div>
        </div>

        <div className="bg-[#0B1530] border border-[#1A294B] rounded-lg p-4">
          <div className="text-xs text-slate-400">High-Deviation Events</div>
          <div className="text-xl font-mono font-semibold text-rose-400 mt-1 tabular-nums">
            {criticalCount}
          </div>
          <div className="text-[11px] font-mono text-slate-500 mt-0.5">Score ≥ {(detectorMetrics.threshold + 0.09).toFixed(2)}</div>
        </div>

        <div className="bg-[#0B1530] border border-[#1A294B] rounded-lg p-4">
          <div className="text-xs text-slate-400">Detector Benchmark F1</div>
          <div className="text-xl font-mono font-semibold text-[#20D6B0] mt-1 tabular-nums">
            {(detectorMetrics.f1 * 100).toFixed(1)}%
          </div>
          <div className="text-[11px] font-mono text-slate-500 mt-0.5">FPR {(detectorMetrics.falsePositiveRate * 100).toFixed(2)}%</div>
        </div>
      </div>

      {/* Main Split: Event Table + Feature Attribution */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <div className="xl:col-span-7 bg-[#0B1530] border border-[#1A294B] rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-[#1A294B] text-sm font-semibold text-white">
            Isolation Forest Event Log
          </div>
          <div className="max-h-[380px] overflow-y-auto">
            <table className="w-full text-xs text-left border-collapse">
              <thead className="bg-[#081024] text-slate-400 border-b border-[#1A294B] sticky top-0">
                <tr>
                  <th className="py-2.5 px-3">Object</th>
                  <th className="py-2.5 px-3">Time</th>
                  <th className="py-2.5 px-3 text-right">Score</th>
                  <th className="py-2.5 px-3">Classification</th>
                  <th className="py-2.5 px-3">Top Driver</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1A294B]">
                {filtered.map((ev, idx) => {
                  const obj = objectMap.get(ev.objectId);
                  const isSel = ev === activeEvent;
                  return (
                    <tr
                      key={idx}
                      onClick={() => setSelectedIdx(idx)}
                      className={`cursor-pointer transition-colors ${
                        isSel ? 'bg-[#168BFF]/15' : 'hover:bg-[#0F1D3D]'
                      }`}
                    >
                      <td className="py-2.5 px-3 font-mono font-semibold text-white">
                        {obj?.callsign ?? ev.objectId}
                      </td>
                      <td className="py-2.5 px-3 font-mono text-slate-300">T+{ev.timestampSec}s</td>
                      <td className="py-2.5 px-3 font-mono text-right text-slate-200 tabular-nums">
                        {ev.anomalyScore.toFixed(4)}
                      </td>
                      <td className="py-2.5 px-3 font-mono">
                        <span
                          className={
                            ev.severity === 'critical'
                              ? 'text-rose-400'
                              : ev.severity === 'warning'
                                ? 'text-amber-400'
                                : 'text-[#20D6B0]'
                          }
                        >
                          {ev.severity === 'critical'
                            ? '✖ Critical'
                            : ev.severity === 'warning'
                              ? '▲ Anomalous'
                              : '● Nominal'}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-slate-300 truncate max-w-[180px]">
                        {ev.contributingFeatures[0]?.label ?? '-'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        <div className="xl:col-span-5 bg-[#0B1530] border border-[#1A294B] rounded-lg p-5 space-y-4">
          {activeEvent ? (
            <>
              <div className="flex items-center justify-between border-b border-[#1A294B] pb-3">
                <div>
                  <div className="text-xs text-slate-400">Selected Event Attribution</div>
                  <div className="text-base font-semibold text-white mt-0.5">
                    {objectMap.get(activeEvent.objectId)?.callsign ?? activeEvent.objectId} · T+{activeEvent.timestampSec}s
                  </div>
                </div>
                <div className="text-right font-mono">
                  <div className="text-lg font-semibold text-amber-400 tabular-nums">
                    {activeEvent.anomalyScore.toFixed(4)}
                  </div>
                  <div className="text-[11px] text-slate-400">
                    {activeEvent.isAnomalous ? 'Exceeds threshold' : 'Within baseline'}
                  </div>
                </div>
              </div>

              <p className="text-xs text-slate-300 leading-relaxed">{activeEvent.summary}</p>

              <div className="space-y-2">
                <div className="text-xs font-medium text-slate-300">
                  Contributing Kinematic Feature Z-Scores
                </div>
                <BarComparisonChart
                  items={activeEvent.contributingFeatures.map((f) => ({
                    label: `${f.label} (${f.value.toFixed(2)} vs ${f.baselineMean.toFixed(2)})`,
                    value: Number((f.contributionWeight * 100).toFixed(1)),
                    color: f.zScore > 2.5 ? '#F59E0B' : '#22D3EE',
                  }))}
                  maxOverride={100}
                  unit="%"
                />
              </div>
            </>
          ) : (
            <div className="py-12 text-center text-xs text-slate-400">
              No anomaly events match the current filter.
            </div>
          )}
        </div>
      </div>

      <AiAssistantPanel simulationId={simulation?.id} geminiConfigured={geminiConfigured} />
    </div>
  );
};
