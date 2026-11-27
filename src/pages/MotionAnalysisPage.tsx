import React, { useState } from 'react';
import { BarComparisonChart } from '../components/Charts';
import { PATTERN_COLORS, PATTERN_LABELS, shieldApi } from '../services/api';
import type { MotionClassificationResult, MovementPattern, SimulatedObjectSummary } from '../types/shieldx';

const FEATURE_META: Array<{ key: keyof MotionClassificationResult['features']; label: string; unit: string }> = [
  { key: 'directionChanges', label: 'Significant Direction Changes', unit: 'count' },
  { key: 'zigzagAlternationScore', label: 'Zigzag Alternation Score', unit: '0-1' },
  { key: 'headingVariation', label: 'Heading Rate StdDev', unit: 'rad/s' },
  { key: 'meanCurvature', label: 'Mean Menger Curvature', unit: '1/km' },
  { key: 'maxCurvature', label: '95th-Pct Peak Curvature', unit: '1/km' },
  { key: 'lateralDisplacement', label: 'Max Lateral Displacement', unit: 'km' },
  { key: 'sinuosity', label: 'Path Sinuosity Ratio', unit: 'ratio' },
  { key: 'velocityMean', label: 'Mean Speed', unit: 'km/s' },
  { key: 'velocityVariation', label: 'Velocity Coeff. of Variation', unit: 'CV' },
  { key: 'accelerationVariation', label: 'Acceleration StdDev', unit: 'km/s²' },
  { key: 'pathIrregularity', label: 'Path Irregularity Index', unit: 'index' },
  { key: 'movementConsistency', label: 'Heading Autocorrelation', unit: '-1..1' },
];

export const MotionAnalysisPage: React.FC<{
  objects: SimulatedObjectSummary[];
  selectedObjectId: string | null;
  onSelectObject: (id: string) => void;
}> = ({ objects, selectedObjectId, onSelectObject }) => {
  const activeObj = objects.find((o) => o.id === selectedObjectId) ?? objects[0] ?? null;
  const [liveResult, setLiveResult] = useState<Omit<MotionClassificationResult, 'simulationId' | 'objectId' | 'createdAt'> | null>(null);
  const [running, setRunning] = useState(false);

  const cls = liveResult ?? activeObj?.classification ?? null;

  const runLiveInference = async () => {
    if (!activeObj) return;
    setRunning(true);
    try {
      const res = await shieldApi.analyzeMotion({ objectId: activeObj.id });
      setLiveResult(res);
    } finally {
      setRunning(false);
    }
  };

  const probItems = (['straight', 'curved', 'zigzag', 'irregular', 'random'] as MovementPattern[]).map((pat) => ({
    label: PATTERN_LABELS[pat],
    value: Number(((cls?.classProbabilities[pat] ?? 0) * 100).toFixed(1)),
    color: PATTERN_COLORS[pat],
  }));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-display font-semibold text-white tracking-tight">
            Motion Pattern Feature Analysis
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            Inspect 12 extracted kinematic descriptors and Random Forest class probability distributions.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <select
            value={activeObj?.id ?? ''}
            onChange={(e) => {
              setLiveResult(null);
              onSelectObject(e.target.value);
            }}
            className="bg-[#0B1530] border border-[#1A294B] rounded px-3 py-1.5 text-xs font-mono text-white"
          >
            {objects.map((o) => (
              <option key={o.id} value={o.id}>
                {o.callsign}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={runLiveInference}
            disabled={!activeObj || running}
            className="px-4 py-1.5 text-xs font-medium bg-[#168BFF] hover:bg-[#168BFF]/90 text-white rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40"
          >
            {running ? 'Running Inference...' : 'Re-Run Classifier'}
          </button>
        </div>
      </div>

      {cls ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Class Probability Distribution */}
          <div className="lg:col-span-5 bg-[#0B1530] border border-[#1A294B] rounded-lg p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-[#1A294B] pb-3">
              <div>
                <div className="text-xs text-slate-400">Predicted Class</div>
                <div
                  className="text-2xl font-display font-semibold mt-0.5"
                  style={{ color: PATTERN_COLORS[cls.predictedClass] }}
                >
                  {PATTERN_LABELS[cls.predictedClass]}
                </div>
              </div>
              <div className="text-right font-mono">
                <div className="text-xl font-semibold text-white tabular-nums">
                  {(cls.confidence * 100).toFixed(1)}%
                </div>
                <div className="text-[11px] text-slate-400">
                  Inference: {cls.latencyMs.toFixed(2)} ms
                </div>
              </div>
            </div>

            <div className="space-y-2">
              <h2 className="text-xs font-medium text-slate-300">Random Forest Class Probabilities</h2>
              <BarComparisonChart items={probItems} maxOverride={100} unit="%" />
            </div>

            {activeObj && (
              <div className="pt-3 border-t border-[#1A294B] text-xs text-slate-400 flex items-center justify-between font-mono">
                <span>Synthetic Generator Truth:</span>
                <span className="text-slate-200 capitalize">{activeObj.truePattern}</span>
              </div>
            )}
          </div>

          {/* 12 Extracted Kinematic Features */}
          <div className="lg:col-span-7 bg-[#0B1530] border border-[#1A294B] rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-[#1A294B] flex items-center justify-between">
              <h2 className="text-sm font-semibold text-white">Extracted Trajectory Feature Vector</h2>
              <span className="text-xs font-mono text-slate-400">12 numerical features</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 divide-y sm:divide-y-0 sm:gap-px bg-[#1A294B]">
              {FEATURE_META.map((fm) => (
                <div key={fm.key} className="bg-[#0B1530] p-3.5 flex items-center justify-between">
                  <div>
                    <div className="text-xs text-slate-300">{fm.label}</div>
                    <div className="text-[11px] font-mono text-slate-500">{fm.unit}</div>
                  </div>
                  <div className="text-sm font-mono font-semibold text-white tabular-nums">
                    {cls.features[fm.key]}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      ) : (
        <div className="bg-[#0B1530] border border-[#1A294B] rounded-lg p-8 text-center text-sm text-slate-400">
          Select an object from an active simulation to inspect motion features.
        </div>
      )}
    </div>
  );
};
