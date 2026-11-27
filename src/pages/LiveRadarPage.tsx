import React, { useMemo } from 'react';
import { LineSeriesChart } from '../components/Charts';
import { RadarViewport } from '../components/RadarViewport';
import { PATTERN_COLORS, PATTERN_LABELS } from '../services/api';
import type { SimulatedObjectSummary, SimulationSummary, TrajectoryPayload } from '../types/shieldx';

interface LiveRadarPageProps {
  simulation: SimulationSummary | null;
  trajectoryData: TrajectoryPayload | null;
  selectedObjectId: string | null;
  onSelectObject: (id: string) => void;
  onPlay: (speed?: number) => void;
  onPause: () => void;
  onReset: () => void;
  onReplay: () => void;
  onSeekStep: (step: number) => void;
}

export const LiveRadarPage: React.FC<LiveRadarPageProps> = ({
  simulation,
  trajectoryData,
  selectedObjectId,
  onSelectObject,
  onPlay,
  onPause,
  onReset,
  onReplay,
  onSeekStep,
}) => {
  const objects = trajectoryData?.objects ?? [];
  const selectedObj: SimulatedObjectSummary | undefined =
    objects.find((o) => o.id === selectedObjectId) ?? objects[0];

  const selectedTracking = useMemo(() => {
    if (!selectedObj || !trajectoryData) return [];
    return trajectoryData.tracking.filter((t) => t.objectId === selectedObj.id);
  }, [selectedObj, trajectoryData]);

  const innovationSeries = useMemo(
    () => [
      {
        label: 'Kalman Innovation (km)',
        color: '#22D3EE',
        values: selectedTracking.map((t) => ({ x: t.timestampSec, y: t.innovationKm })),
      },
      {
        label: 'Position Uncertainty (km)',
        color: '#9470FF',
        dashed: true,
        values: selectedTracking.map((t) => ({ x: t.timestampSec, y: t.positionUncertaintyKm })),
      },
    ],
    [selectedTracking],
  );

  const latestTrk = selectedTracking[selectedTracking.length - 1] ?? selectedObj?.latestTracking;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-display font-semibold text-white tracking-tight">
          Live Radar & Multi-Object Kalman Tracking
        </h1>
        <p className="text-sm text-slate-400 mt-1">
          Interactive airspace sector with Mahalanobis GNN data association, Kalman state estimation, and real-time playback.
        </p>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <div className="xl:col-span-8">
          <RadarViewport
            simulation={trajectoryData?.simulation ?? simulation}
            objects={objects}
            points={trajectoryData?.points ?? []}
            tracking={trajectoryData?.tracking ?? []}
            predictions={trajectoryData?.predictions ?? []}
            selectedObjectId={selectedObj?.id ?? null}
            onSelectObject={onSelectObject}
            onPlay={onPlay}
            onPause={onPause}
            onReset={onReset}
            onReplay={onReplay}
            onSeekStep={onSeekStep}
            heightClass="h-[540px]"
          />
        </div>

        <div className="xl:col-span-4 space-y-4">
          {/* Object Selector */}
          <div className="bg-[#0B1530] border border-[#1A294B] rounded-lg p-4 space-y-3">
            <h2 className="text-sm font-semibold text-white">Tracked Objects ({objects.length})</h2>
            <div className="grid grid-cols-2 gap-2">
              {objects.map((obj) => {
                const pat = obj.classification?.predictedClass ?? obj.truePattern;
                const active = obj.id === selectedObj?.id;
                return (
                  <button
                    key={obj.id}
                    type="button"
                    onClick={() => onSelectObject(obj.id)}
                    className={`p-2.5 rounded border text-left transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#168BFF]/15 border-[#168BFF] text-white'
                        : 'bg-[#050B18] border-[#1A294B] text-slate-300 hover:border-slate-500'
                    }`}
                  >
                    <div className="flex items-center justify-between text-xs font-mono font-semibold">
                      <span>{obj.callsign}</span>
                      <span
                        className="w-2 h-2 rounded-sm"
                        style={{ backgroundColor: PATTERN_COLORS[pat] }}
                      />
                    </div>
                    <div className="text-[11px] text-slate-400 mt-1">
                      {PATTERN_LABELS[pat]} · {obj.latestTracking?.estSpeedKmPerSec.toFixed(2) ?? '-'} km/s
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Selected Kalman State Telemetry */}
          {selectedObj && (
            <div className="bg-[#0B1530] border border-[#1A294B] rounded-lg p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-white">
                  Kalman State · {selectedObj.callsign}
                </h2>
                <span className="text-xs font-mono text-[#20D6B0]">
                  {latestTrk ? `${(latestTrk.trackingConfidence * 100).toFixed(1)}% Lock` : 'Pending'}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-3 text-xs">
                <div className="p-2.5 bg-[#050B18] border border-[#1A294B] rounded">
                  <div className="text-slate-400">Est. Coordinates</div>
                  <div className="font-mono text-white mt-0.5 tabular-nums">
                    {latestTrk ? `${latestTrk.estX.toFixed(2)}, ${latestTrk.estY.toFixed(2)} km` : '-'}
                  </div>
                </div>
                <div className="p-2.5 bg-[#050B18] border border-[#1A294B] rounded">
                  <div className="text-slate-400">Velocity Vector</div>
                  <div className="font-mono text-white mt-0.5 tabular-nums">
                    {latestTrk ? `${latestTrk.estVx.toFixed(2)}, ${latestTrk.estVy.toFixed(2)} km/s` : '-'}
                  </div>
                </div>
                <div className="p-2.5 bg-[#050B18] border border-[#1A294B] rounded">
                  <div className="text-slate-400">Heading / Speed</div>
                  <div className="font-mono text-[#22D3EE] mt-0.5 tabular-nums">
                    {latestTrk ? `${latestTrk.estHeadingDeg.toFixed(1)}° · ${latestTrk.estSpeedKmPerSec.toFixed(2)} km/s` : '-'}
                  </div>
                </div>
                <div className="p-2.5 bg-[#050B18] border border-[#1A294B] rounded">
                  <div className="text-slate-400">Uncertainty Radius</div>
                  <div className="font-mono text-slate-200 mt-0.5 tabular-nums">
                    {latestTrk ? `±${latestTrk.positionUncertaintyKm.toFixed(3)} km` : '-'}
                  </div>
                </div>
              </div>

              <div className="pt-2 border-t border-[#1A294B]">
                <LineSeriesChart
                  title="Filter Innovation & Covariance Uncertainty"
                  xLabel="Time (s)"
                  yLabel="km"
                  series={innovationSeries}
                  height={185}
                />
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
