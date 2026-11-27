import React from 'react';
import { AiAssistantPanel } from '../components/AiAssistantPanel';
import { BarComparisonChart } from '../components/Charts';
import { RadarViewport } from '../components/RadarViewport';
import { PATTERN_COLORS, PATTERN_LABELS } from '../services/api';
import type {
  AnalyticsOverviewResponse,
  NavSection,
  SimulatedObjectSummary,
  TrajectoryPayload,
} from '../types/shieldx';

interface OverviewPageProps {
  overview: AnalyticsOverviewResponse;
  trajectoryData: TrajectoryPayload | null;
  selectedObjectId: string | null;
  geminiConfigured: boolean;
  onSelectObject: (id: string) => void;
  onSelectSimulation: (simId: string) => void;
  onNavigate: (nav: NavSection) => void;
  onPlay: (speed?: number) => void;
  onPause: () => void;
  onReset: () => void;
  onReplay: () => void;
  onSeekStep: (step: number) => void;
}

export const OverviewPage: React.FC<OverviewPageProps> = ({
  overview,
  trajectoryData,
  selectedObjectId,
  geminiConfigured,
  onSelectObject,
  onSelectSimulation,
  onNavigate,
  onPlay,
  onPause,
  onReset,
  onReplay,
  onSeekStep,
}) => {
  const { kpis, activeSimulation, activeObjects, recentEvents, patternDistribution, modelPerformance, simulations } =
    overview;

  const objectById = new Map<string, SimulatedObjectSummary>();
  for (const obj of activeObjects) objectById.set(obj.id, obj);

  const distItems = (['zigzag', 'straight', 'curved', 'irregular', 'random'] as const).map((pat) => ({
    label: PATTERN_LABELS[pat],
    value: patternDistribution[pat] ?? 0,
    color: PATTERN_COLORS[pat],
  }));

  return (
    <div className="space-y-6">
      {/* Header Row */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-display font-semibold text-white tracking-tight">
            Surveillance Command Overview
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            Real-time synthetic airspace telemetry, Kalman tracking, zigzag pattern recognition, and anomaly intelligence.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onNavigate('studio')}
            className="px-4 py-2 text-xs font-medium bg-[#168BFF] hover:bg-[#168BFF]/90 text-white rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            New Simulation
          </button>
          <button
            type="button"
            onClick={() => onNavigate('trajectory')}
            className="px-4 py-2 text-xs font-medium bg-[#0B1530] border border-[#1A294B] hover:border-slate-500 text-slate-200 rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Zigzag Analysis
          </button>
        </div>
      </div>

      {/* 6 Computed KPI Cards */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-4">
        <div className="bg-[#0B1530] border border-[#1A294B] rounded-lg p-4">
          <div className="text-xs text-slate-400">Total Simulated Objects</div>
          <div className="text-2xl font-mono font-semibold text-white mt-1.5 tabular-nums">
            {kpis.totalSimulatedObjects}
          </div>
          <div className="text-[11px] font-mono text-slate-500 mt-1">
            Across {kpis.totalSimulations} scenarios
          </div>
        </div>

        <div className="bg-[#0B1530] border border-[#1A294B] rounded-lg p-4">
          <div className="text-xs text-slate-400">Currently Tracked</div>
          <div className="text-2xl font-mono font-semibold text-[#20D6B0] mt-1.5 tabular-nums">
            {kpis.currentlyTrackedObjects}
          </div>
          <div className="text-[11px] font-mono text-slate-500 mt-1">
            Kalman active sector
          </div>
        </div>

        <div className="bg-[#0B1530] border border-[#1A294B] rounded-lg p-4">
          <div className="text-xs text-slate-400">Irregular / Zigzag</div>
          <div className="text-2xl font-mono font-semibold text-[#22D3EE] mt-1.5 tabular-nums">
            {kpis.detectedIrregularOrZigzag}
          </div>
          <div className="text-[11px] font-mono text-slate-500 mt-1">
            Classified maneuvers
          </div>
        </div>

        <div className="bg-[#0B1530] border border-[#1A294B] rounded-lg p-4">
          <div className="text-xs text-slate-400">Anomaly Events</div>
          <div className="text-2xl font-mono font-semibold text-amber-400 mt-1.5 tabular-nums">
            {kpis.anomalyEventCount}
          </div>
          <div className="text-[11px] font-mono text-slate-500 mt-1">
            Isolation Forest flags
          </div>
        </div>

        <div className="bg-[#0B1530] border border-[#1A294B] rounded-lg p-4">
          <div className="text-xs text-slate-400">Model Confidence</div>
          <div className="text-2xl font-mono font-semibold text-white mt-1.5 tabular-nums">
            {(kpis.avgModelConfidence * 100).toFixed(1)}%
          </div>
          <div className="text-[11px] font-mono text-slate-500 mt-1">
            Mean classifier score
          </div>
        </div>

        <div className="bg-[#0B1530] border border-[#1A294B] rounded-lg p-4">
          <div className="text-xs text-slate-400">Avg Latency</div>
          <div className="text-2xl font-mono font-semibold text-white mt-1.5 tabular-nums">
            {kpis.avgProcessingLatencyMs.toFixed(2)} ms
          </div>
          <div className="text-[11px] font-mono text-slate-500 mt-1">
            Track + ML pipeline
          </div>
        </div>
      </div>

      {/* Main Split: Radar Viewport + Right Analytical Column */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <div className="xl:col-span-8">
          <RadarViewport
            simulation={trajectoryData?.simulation ?? activeSimulation}
            objects={trajectoryData?.objects ?? activeObjects}
            points={trajectoryData?.points ?? []}
            tracking={trajectoryData?.tracking ?? []}
            predictions={trajectoryData?.predictions ?? overview.predictions}
            selectedObjectId={selectedObjectId}
            onSelectObject={onSelectObject}
            onPlay={onPlay}
            onPause={onPause}
            onReset={onReset}
            onReplay={onReplay}
            onSeekStep={onSeekStep}
          />
        </div>

        <div className="xl:col-span-4 space-y-6">
          {/* Motion-Pattern Distribution */}
          <div className="bg-[#0B1530] border border-[#1A294B] rounded-lg p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-white">Motion-Pattern Distribution</h2>
              <button
                type="button"
                onClick={() => onNavigate('motion')}
                className="text-xs text-[#22D3EE] hover:underline cursor-pointer"
              >
                Feature Lab
              </button>
            </div>
            <BarComparisonChart items={distItems} />
          </div>

          {/* Model Health Summary */}
          <div className="bg-[#0B1530] border border-[#1A294B] rounded-lg p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-white">Model Health & Held-Out Accuracy</h2>
              <button
                type="button"
                onClick={() => onNavigate('models')}
                className="text-xs text-[#22D3EE] hover:underline cursor-pointer"
              >
                Metrics
              </button>
            </div>
            <div className="divide-y divide-[#1A294B] text-xs">
              <div className="py-2 flex items-center justify-between">
                <div>
                  <div className="text-slate-200 font-medium">Random Forest Classifier</div>
                  <div className="text-slate-500 font-mono">
                    {modelPerformance.classifier.testSamples} test samples
                  </div>
                </div>
                <div className="text-right font-mono">
                  <div className="text-[#20D6B0]">
                    {modelPerformance.classifier.trained
                      ? `${(modelPerformance.classifier.accuracy * 100).toFixed(1)}% Acc`
                      : 'Not Trained'}
                  </div>
                  <div className="text-slate-400">F1 {(modelPerformance.classifier.macroF1 * 100).toFixed(1)}%</div>
                </div>
              </div>

              <div className="py-2 flex items-center justify-between">
                <div>
                  <div className="text-slate-200 font-medium">Isolation Forest Detector</div>
                  <div className="text-slate-500 font-mono">
                    Threshold {modelPerformance.anomalyDetector.threshold.toFixed(3)}
                  </div>
                </div>
                <div className="text-right font-mono">
                  <div className="text-[#22D3EE]">
                    {(modelPerformance.anomalyDetector.precision * 100).toFixed(1)}% Prec
                  </div>
                  <div className="text-slate-400">
                    Recall {(modelPerformance.anomalyDetector.recall * 100).toFixed(1)}%
                  </div>
                </div>
              </div>

              <div className="py-2 flex items-center justify-between">
                <div>
                  <div className="text-slate-200 font-medium">Sequence Trajectory Predictor</div>
                  <div className="text-slate-500 font-mono">
                    {modelPerformance.predictor.horizonSteps}-step horizon
                  </div>
                </div>
                <div className="text-right font-mono">
                  <div className="text-[#168BFF]">
                    {modelPerformance.predictor.mlOverallMaeKm.toFixed(2)} km MAE
                  </div>
                  <div className="text-slate-400">
                    Kalman {modelPerformance.predictor.kalmanOverallMaeKm.toFixed(2)} km
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Recent Analytical Events */}
          <div className="bg-[#0B1530] border border-[#1A294B] rounded-lg p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-white">Recent Analytical Events</h2>
              <button
                type="button"
                onClick={() => onNavigate('anomaly')}
                className="text-xs text-[#22D3EE] hover:underline cursor-pointer"
              >
                View All
              </button>
            </div>
            <div className="space-y-2.5 max-h-[220px] overflow-y-auto pr-1">
              {recentEvents.length === 0 ? (
                <p className="text-xs text-slate-500">No analytical events recorded yet.</p>
              ) : (
                recentEvents.slice(0, 6).map((ev, i) => {
                  const obj = objectById.get(ev.objectId);
                  return (
                    <div
                      key={i}
                      className="p-2.5 bg-[#050B18] border border-[#1A294B] rounded text-xs space-y-1"
                    >
                      <div className="flex items-center justify-between font-mono">
                        <span className="text-slate-200 font-medium">
                          {obj?.callsign ?? ev.objectId} · T+{ev.timestampSec}s
                        </span>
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
                              ? '▲ Warning'
                              : '● Nominal'}{' '}
                          ({ev.anomalyScore.toFixed(3)})
                        </span>
                      </div>
                      <p className="text-slate-400 leading-snug">{ev.summary}</p>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Object Tracking Table */}
      <div className="bg-[#0B1530] border border-[#1A294B] rounded-lg overflow-hidden">
        <div className="px-4 py-3 border-b border-[#1A294B] flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-sm font-semibold text-white">Active Sector Object Tracking Table</h2>
          <span className="text-xs font-mono text-slate-400">
            Click any track row to focus radar & telemetry inspector
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left border-collapse">
            <thead>
              <tr className="border-b border-[#1A294B] bg-[#081024] text-slate-400">
                <th className="py-2.5 px-4 font-medium">Callsign</th>
                <th className="py-2.5 px-4 font-medium">Track Status</th>
                <th className="py-2.5 px-4 font-medium">Predicted Pattern</th>
                <th className="py-2.5 px-4 font-medium text-right">Confidence</th>
                <th className="py-2.5 px-4 font-medium text-right">Est. Position (km)</th>
                <th className="py-2.5 px-4 font-medium text-right">Speed (km/s)</th>
                <th className="py-2.5 px-4 font-medium text-right">Heading</th>
                <th className="py-2.5 px-4 font-medium text-right">Dir Changes</th>
                <th className="py-2.5 px-4 font-medium text-right">Anomaly Score</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1A294B]">
              {activeObjects.map((obj) => {
                const trk = obj.latestTracking;
                const cls = obj.classification;
                const anom = obj.latestAnomaly;
                const isSelected = obj.id === selectedObjectId;
                const pattern = cls?.predictedClass ?? obj.truePattern;

                return (
                  <tr
                    key={obj.id}
                    onClick={() => onSelectObject(obj.id)}
                    className={`cursor-pointer transition-colors ${
                      isSelected ? 'bg-[#168BFF]/12' : 'hover:bg-[#0F1D3D]'
                    }`}
                  >
                    <td className="py-2.5 px-4 font-mono font-semibold text-white">
                      {obj.callsign}
                    </td>
                    <td className="py-2.5 px-4 font-mono">
                      <span
                        className={
                          trk?.trackStatus === 'acquired'
                            ? 'text-[#20D6B0]'
                            : trk?.trackStatus === 'coasting'
                              ? 'text-amber-400'
                              : 'text-slate-400'
                        }
                      >
                        {trk?.trackStatus === 'acquired'
                          ? '● Acquired'
                          : trk?.trackStatus === 'coasting'
                            ? '▲ Coasting'
                            : '○ Tentative'}
                      </span>
                    </td>
                    <td className="py-2.5 px-4">
                      <span className="inline-flex items-center gap-1.5 text-slate-200">
                        <span
                          className="w-2 h-2 rounded-sm inline-block"
                          style={{ backgroundColor: PATTERN_COLORS[pattern] }}
                        />
                        {PATTERN_LABELS[pattern]}
                      </span>
                    </td>
                    <td className="py-2.5 px-4 font-mono text-right text-slate-200 tabular-nums">
                      {cls ? `${(cls.confidence * 100).toFixed(1)}%` : '-'}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-right text-slate-300 tabular-nums">
                      {trk ? `${trk.estX.toFixed(1)}, ${trk.estY.toFixed(1)}` : '-'}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-right text-slate-300 tabular-nums">
                      {trk ? trk.estSpeedKmPerSec.toFixed(2) : '-'}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-right text-slate-300 tabular-nums">
                      {trk ? `${trk.estHeadingDeg.toFixed(1)}°` : '-'}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-right text-[#22D3EE] tabular-nums">
                      {cls ? cls.features.directionChanges : '-'}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-right tabular-nums">
                      <span
                        className={
                          anom?.severity === 'critical'
                            ? 'text-rose-400'
                            : anom?.severity === 'warning'
                              ? 'text-amber-400'
                              : 'text-[#20D6B0]'
                        }
                      >
                        {anom ? anom.anomalyScore.toFixed(3) : '-'}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Bottom Grid: AI Intelligence Summary + Simulation Activity History */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-7">
          <AiAssistantPanel simulationId={activeSimulation?.id} geminiConfigured={geminiConfigured} compact />
        </div>

        <div className="lg:col-span-5 bg-[#0B1530] border border-[#1A294B] rounded-lg p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-white">Simulation Activity History</h2>
            <button
              type="button"
              onClick={() => onNavigate('studio')}
              className="text-xs text-[#22D3EE] hover:underline cursor-pointer"
            >
              Manage Scenarios
            </button>
          </div>
          <div className="divide-y divide-[#1A294B]">
            {simulations.slice(0, 5).map((sim) => (
              <div
                key={sim.id}
                onClick={() => onSelectSimulation(sim.id)}
                className="py-2.5 flex items-center justify-between gap-3 cursor-pointer hover:bg-[#0F1D3D]/60 px-2 -mx-2 rounded transition-colors"
              >
                <div className="min-w-0">
                  <div className="text-xs font-medium text-slate-100 truncate">{sim.name}</div>
                  <div className="text-[11px] font-mono text-slate-400">
                    {sim.objectCount} objects · {sim.durationSec}s · {sim.samplingHz} Hz
                  </div>
                </div>
                <span className="text-[11px] font-mono text-slate-300 whitespace-nowrap shrink-0">
                  {sim.status === 'running'
                    ? '● Running'
                    : sim.status === 'completed'
                      ? '✓ Done'
                      : '❚❚ Paused'}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
