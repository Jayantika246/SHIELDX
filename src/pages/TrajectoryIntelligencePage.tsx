import React, { useEffect, useMemo, useState } from 'react';
import { AiAssistantPanel } from '../components/AiAssistantPanel';
import { LineSeriesChart, TrajectoryComparisonPlot } from '../components/Charts';
import { PATTERN_COLORS, PATTERN_LABELS, shieldApi } from '../services/api';
import type {
  SimulatedObjectSummary,
  SimulationSummary,
  TrackingStateRecord,
  TrajectoryPointRecord,
} from '../types/shieldx';

interface TrajectoryIntelligencePageProps {
  simulation: SimulationSummary | null;
  objects: SimulatedObjectSummary[];
  selectedObjectId: string | null;
  geminiConfigured: boolean;
  onSelectObject: (id: string) => void;
}

export const TrajectoryIntelligencePage: React.FC<TrajectoryIntelligencePageProps> = ({
  simulation,
  objects,
  selectedObjectId,
  geminiConfigured,
  onSelectObject,
}) => {
  // Default to a zigzag object if present so the showcase immediately highlights zigzag intelligence
  const activeObj =
    objects.find((o) => o.id === selectedObjectId) ??
    objects.find((o) => o.classification?.predictedClass === 'zigzag' || o.truePattern === 'zigzag') ??
    objects[0] ??
    null;

  const [points, setPoints] = useState<TrajectoryPointRecord[]>([]);
  const [tracking, setTracking] = useState<TrackingStateRecord[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!activeObj) return;
    let cancelled = false;
    setLoading(true);
    shieldApi
      .getObjectHistory(activeObj.id)
      .then((res) => {
        if (!cancelled) {
          setPoints(res.points);
          setTracking(res.tracking);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeObj?.id]);

  // Compute turning-angle series and detect direction-change inflection indices
  const analysis = useMemo(() => {
    if (tracking.length < 4) {
      return {
        headingRateSeries: [],
        lateralOffsetSeries: [],
        inflectionIndices: [] as number[],
      };
    }

    const start = tracking[0];
    const end = tracking[tracking.length - 1];
    const chordDx = end.estX - start.estX;
    const chordDy = end.estY - start.estY;
    const chordLen = Math.max(0.01, Math.hypot(chordDx, chordDy));

    const lateralOffsetSeries = tracking.map((t) => {
      const cross = (t.estX - start.estX) * chordDy - (t.estY - start.estY) * chordDx;
      return { x: t.timestampSec, y: Number((cross / chordLen).toFixed(3)) };
    });

    const headingRateSeries: Array<{ x: number; y: number }> = [];
    const inflectionIndices: number[] = [];

    let prevSign = 0;
    for (let i = 1; i < tracking.length; i++) {
      let dH = tracking[i].estHeadingDeg - tracking[i - 1].estHeadingDeg;
      while (dH > 180) dH -= 360;
      while (dH < -180) dH += 360;
      const dt = Math.max(0.1, tracking[i].timestampSec - tracking[i - 1].timestampSec);
      const rate = dH / dt;
      headingRateSeries.push({ x: tracking[i].timestampSec, y: Number(rate.toFixed(2)) });

      if (Math.abs(rate) > 4.5) {
        const sign = Math.sign(rate);
        if (prevSign !== 0 && sign !== prevSign) {
          inflectionIndices.push(i);
        }
        prevSign = sign;
      }
    }

    return { headingRateSeries, lateralOffsetSeries, inflectionIndices };
  }, [tracking]);

  const cls = activeObj?.classification;
  const pattern = cls?.predictedClass ?? activeObj?.truePattern ?? 'zigzag';

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-display font-semibold text-white tracking-tight">
            Intelligent Zigzag Trajectory Analysis
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            Inspect alternating lateral maneuvers, heading inflection points, Kalman state smoothing, and pattern classification evidence.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <label htmlFor="traj-obj-select" className="text-xs text-slate-400">
            Object:
          </label>
          <select
            id="traj-obj-select"
            value={activeObj?.id ?? ''}
            onChange={(e) => onSelectObject(e.target.value)}
            className="bg-[#0B1530] border border-[#1A294B] rounded px-3 py-1.5 text-xs font-mono text-white"
          >
            {objects.map((o) => (
              <option key={o.id} value={o.id}>
                {o.callsign} ({PATTERN_LABELS[o.classification?.predictedClass ?? o.truePattern]})
              </option>
            ))}
          </select>
        </div>
      </div>

      {activeObj && (
        <>
          {/* Summary KPI Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
            <div className="bg-[#0B1530] border border-[#1A294B] rounded-lg p-4">
              <div className="text-xs text-slate-400">Classified Motion</div>
              <div
                className="text-xl font-display font-semibold mt-1"
                style={{ color: PATTERN_COLORS[pattern] }}
              >
                {PATTERN_LABELS[pattern]}
              </div>
              <div className="text-[11px] font-mono text-slate-400 mt-0.5">
                {cls ? `${(cls.confidence * 100).toFixed(1)}% confidence` : 'Pending'}
              </div>
            </div>

            <div className="bg-[#0B1530] border border-[#1A294B] rounded-lg p-4">
              <div className="text-xs text-slate-400">Direction Changes</div>
              <div className="text-xl font-mono font-semibold text-[#22D3EE] mt-1 tabular-nums">
                {cls?.features.directionChanges ?? 0}
              </div>
              <div className="text-[11px] font-mono text-slate-400 mt-0.5">
                {analysis.inflectionIndices.length} reversal inflections
              </div>
            </div>

            <div className="bg-[#0B1530] border border-[#1A294B] rounded-lg p-4">
              <div className="text-xs text-slate-400">Zigzag Alternation</div>
              <div className="text-xl font-mono font-semibold text-white mt-1 tabular-nums">
                {cls ? cls.features.zigzagAlternationScore.toFixed(3) : '0.000'}
              </div>
              <div className="text-[11px] font-mono text-slate-400 mt-0.5">
                Turn sign regularity [0..1]
              </div>
            </div>

            <div className="bg-[#0B1530] border border-[#1A294B] rounded-lg p-4">
              <div className="text-xs text-slate-400">Max Lateral Offset</div>
              <div className="text-xl font-mono font-semibold text-white mt-1 tabular-nums">
                {cls ? `${cls.features.lateralDisplacement.toFixed(2)} km` : '-'}
              </div>
              <div className="text-[11px] font-mono text-slate-400 mt-0.5">
                Sinuosity {cls?.features.sinuosity.toFixed(2) ?? '1.00'}x
              </div>
            </div>

            <div className="bg-[#0B1530] border border-[#1A294B] rounded-lg p-4">
              <div className="text-xs text-slate-400">Mean Curvature</div>
              <div className="text-xl font-mono font-semibold text-white mt-1 tabular-nums">
                {cls ? cls.features.meanCurvature.toFixed(4) : '-'}
              </div>
              <div className="text-[11px] font-mono text-slate-400 mt-0.5">
                Peak {cls?.features.maxCurvature.toFixed(3) ?? '-'} /km
              </div>
            </div>
          </div>

          {/* Main Visual Split */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
            <div className="xl:col-span-7 bg-[#0B1530] border border-[#1A294B] rounded-lg p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-white">
                  Spatial Path & Detected Heading Inflections
                </h2>
                <div className="flex items-center gap-4 text-[11px] text-slate-400">
                  <span className="flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-slate-400/60" />
                    Noisy Observations
                  </span>
                  <span className="flex items-center gap-1.5">
                    <span className="w-3 h-0.5 bg-[#168BFF]" />
                    Kalman Track
                  </span>
                  <span className="flex items-center gap-1.5">
                    <span className="w-2 h-2 rotate-45 bg-amber-400" />
                    Direction Reversal
                  </span>
                </div>
              </div>

              {loading ? (
                <div className="h-[320px] flex items-center justify-center text-xs font-mono text-slate-400">
                  Loading coordinate sequence...
                </div>
              ) : (
                <TrajectoryComparisonPlot
                  observed={points.map((p) => ({ x: p.observedX, y: p.observedY }))}
                  kalman={tracking.map((t) => ({ x: t.estX, y: t.estY }))}
                  inflectionIndices={analysis.inflectionIndices}
                  height={330}
                />
              )}

              <p className="text-xs text-slate-400 leading-relaxed">
                Non-operational note: Zigzag classification identifies alternating lateral heading maneuvers from synthetic
                kinematics and does not establish hostile intent.
              </p>
            </div>

            <div className="xl:col-span-5 space-y-4">
              <div className="bg-[#0B1530] border border-[#1A294B] rounded-lg p-4">
                <LineSeriesChart
                  title="Cross-Track Lateral Displacement Waveform (km)"
                  xLabel="Time (s)"
                  yLabel="km"
                  series={[
                    {
                      label: 'Lateral Offset',
                      color: '#22D3EE',
                      values: analysis.lateralOffsetSeries,
                    },
                  ]}
                  height={165}
                />
              </div>

              <div className="bg-[#0B1530] border border-[#1A294B] rounded-lg p-4">
                <LineSeriesChart
                  title="Angular Turn Rate (deg/s)"
                  xLabel="Time (s)"
                  yLabel="deg/s"
                  series={[
                    {
                      label: 'Heading Rate',
                      color: '#F59E0B',
                      values: analysis.headingRateSeries,
                    },
                  ]}
                  height={165}
                />
              </div>
            </div>
          </div>

          <AiAssistantPanel simulationId={simulation?.id} geminiConfigured={geminiConfigured} />
        </>
      )}
    </div>
  );
};
