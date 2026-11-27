import React, { useEffect, useState } from 'react';
import { LineSeriesChart, TrajectoryComparisonPlot } from '../components/Charts';
import { PATTERN_LABELS, shieldApi } from '../services/api';
import type {
  PredictionComparisonResult,
  SimulatedObjectSummary,
  TrackingStateRecord,
  TrajectoryPointRecord,
} from '../types/shieldx';

export const PredictionLabPage: React.FC<{
  objects: SimulatedObjectSummary[];
  selectedObjectId: string | null;
  onSelectObject: (id: string) => void;
}> = ({ objects, selectedObjectId, onSelectObject }) => {
  const activeObj = objects.find((o) => o.id === selectedObjectId) ?? objects[0] ?? null;

  const [points, setPoints] = useState<TrajectoryPointRecord[]>([]);
  const [tracking, setTracking] = useState<TrackingStateRecord[]>([]);
  const [prediction, setPrediction] = useState<PredictionComparisonResult | null>(null);
  const [anchorStep, setAnchorStep] = useState(35);
  const [horizonSteps, setHorizonSteps] = useState(10);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!activeObj) return;
    let cancelled = false;
    setLoading(true);
    shieldApi
      .getObjectHistory(activeObj.id)
      .then((res) => {
        if (cancelled) return;
        setPoints(res.points);
        setTracking(res.tracking);
        setPrediction(res.prediction);
        if (res.prediction) {
          setAnchorStep(res.prediction.baseStepIndex);
        } else if (res.points.length > 12) {
          setAnchorStep(Math.max(8, res.points.length - 11));
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeObj?.id]);

  const runForecast = async () => {
    if (!activeObj) return;
    setLoading(true);
    try {
      const res = await shieldApi.computePrediction(activeObj.id, anchorStep, horizonSteps);
      setPrediction(res);
    } finally {
      setLoading(false);
    }
  };

  const maxAnchor = Math.max(10, points.length - 2);
  const obsSlice = points.slice(0, (prediction?.baseStepIndex ?? anchorStep) + 1);
  const trkSlice = tracking.slice(0, (prediction?.baseStepIndex ?? anchorStep) + 1);

  // Per-step error comparison when ground truth future is available
  const stepErrorSeries = (() => {
    if (!prediction || prediction.actualFuture.length === 0) return [];
    const n = Math.min(prediction.actualFuture.length, prediction.kalmanForecast.length, prediction.mlForecast.length);
    const kalmanPts = [];
    const mlPts = [];
    for (let i = 0; i < n; i++) {
      const truth = prediction.actualFuture[i];
      const kf = prediction.kalmanForecast[i];
      const ml = prediction.mlForecast[i];
      kalmanPts.push({ x: i + 1, y: Number(Math.hypot(kf.x - truth.x, kf.y - truth.y).toFixed(3)) });
      mlPts.push({ x: i + 1, y: Number(Math.hypot(ml.x - truth.x, ml.y - truth.y).toFixed(3)) });
    }
    return [
      { label: 'Kalman State-Space Error (km)', color: '#9470FF', dashed: true, values: kalmanPts },
      { label: 'ML Sequence Regressor Error (km)', color: '#22D3EE', values: mlPts },
    ];
  })();

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-display font-semibold text-white tracking-tight">
            Trajectory Prediction Laboratory
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            Compare Kalman State-Space extrapolation against the trained Random Forest Sequence Regressor with 95% uncertainty intervals.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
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
          <button
            type="button"
            onClick={runForecast}
            disabled={!activeObj || loading}
            className="px-4 py-1.5 text-xs font-medium bg-[#168BFF] hover:bg-[#168BFF]/90 text-white rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40"
          >
            {loading ? 'Forecasting...' : 'Generate Forecast'}
          </button>
        </div>
      </div>

      {/* Parameter Bar */}
      <div className="bg-[#0B1530] border border-[#1A294B] rounded-lg p-4 grid grid-cols-1 md:grid-cols-3 gap-4 items-center">
        <div>
          <div className="flex items-center justify-between text-xs mb-1">
            <span className="text-slate-300">Historical Cutoff Step</span>
            <span className="font-mono text-[#22D3EE]">Step {anchorStep}</span>
          </div>
          <input
            type="range"
            min={8}
            max={maxAnchor}
            value={Math.min(anchorStep, maxAnchor)}
            onChange={(e) => setAnchorStep(Number(e.target.value))}
            className="w-full accent-[#168BFF] cursor-pointer"
          />
        </div>

        <div>
          <div className="flex items-center justify-between text-xs mb-1">
            <span className="text-slate-300">Forecast Horizon</span>
            <span className="font-mono text-[#22D3EE]">{horizonSteps} steps</span>
          </div>
          <input
            type="range"
            min={4}
            max={10}
            value={horizonSteps}
            onChange={(e) => setHorizonSteps(Number(e.target.value))}
            className="w-full accent-[#168BFF] cursor-pointer"
          />
        </div>

        <div className="grid grid-cols-2 gap-3 text-xs">
          <div className="p-2.5 bg-[#050B18] border border-[#1A294B] rounded">
            <div className="text-slate-400">Kalman Forecast MAE</div>
            <div className="font-mono font-semibold text-[#9470FF] mt-0.5 tabular-nums">
              {prediction?.kalmanMaeKm !== null && prediction?.kalmanMaeKm !== undefined
                ? `${prediction.kalmanMaeKm.toFixed(3)} km`
                : 'Future Horizon'}
            </div>
          </div>
          <div className="p-2.5 bg-[#050B18] border border-[#1A294B] rounded">
            <div className="text-slate-400">ML Regressor MAE</div>
            <div className="font-mono font-semibold text-[#22D3EE] mt-0.5 tabular-nums">
              {prediction?.mlMaeKm !== null && prediction?.mlMaeKm !== undefined
                ? `${prediction.mlMaeKm.toFixed(3)} km`
                : 'Future Horizon'}
            </div>
          </div>
        </div>
      </div>

      {/* Main Forecast Plot & Step Error Chart */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <div className="xl:col-span-7 bg-[#0B1530] border border-[#1A294B] rounded-lg p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-white">
              Historical Track vs Forecasted Horizon
            </h2>
            <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-400">
              <span className="flex items-center gap-1">
                <span className="w-3 h-0.5 bg-[#168BFF]" /> Historical Kalman
              </span>
              <span className="flex items-center gap-1">
                <span className="w-3 h-0.5 bg-[#20D6B0]" /> Ground Truth Future
              </span>
              <span className="flex items-center gap-1">
                <span className="w-3 h-0.5 bg-[#9470FF]" /> Kalman Forecast
              </span>
              <span className="flex items-center gap-1">
                <span className="w-3 h-0.5 bg-[#22D3EE]" /> ML Sequence + 95% Interval
              </span>
            </div>
          </div>

          <TrajectoryComparisonPlot
            observed={obsSlice.map((p) => ({ x: p.observedX, y: p.observedY }))}
            kalman={trkSlice.map((t) => ({ x: t.estX, y: t.estY }))}
            kalmanForecast={prediction?.kalmanForecast ?? []}
            mlForecast={prediction?.mlForecast ?? []}
            actualFuture={prediction?.actualFuture ?? []}
            height={340}
          />

          <p className="text-xs text-slate-400">
            Forecasted positions represent probabilistic model estimates with expanding uncertainty radii and are not guaranteed future coordinates.
          </p>
        </div>

        <div className="xl:col-span-5 space-y-4">
          <div className="bg-[#0B1530] border border-[#1A294B] rounded-lg p-4">
            <h2 className="text-sm font-semibold text-white mb-2">
              Position Error Across Forecast Horizon
            </h2>
            {stepErrorSeries.length > 0 ? (
              <LineSeriesChart
                xLabel="Horizon Step (+k)"
                yLabel="Error (km)"
                series={stepErrorSeries}
                height={200}
              />
            ) : (
              <p className="text-xs text-slate-400 py-8 text-center">
                Lower the Historical Cutoff Step to compare predictions against held-out future ground truth.
              </p>
            )}
          </div>

          {/* Forecast Step Coordinates Table */}
          <div className="bg-[#0B1530] border border-[#1A294B] rounded-lg overflow-hidden">
            <div className="px-4 py-2.5 border-b border-[#1A294B] text-xs font-semibold text-white">
              Horizon Forecast Table (ML Sequence vs Kalman)
            </div>
            <div className="max-h-[210px] overflow-y-auto">
              <table className="w-full text-[11px] font-mono text-left border-collapse">
                <thead className="bg-[#081024] text-slate-400 border-b border-[#1A294B]">
                  <tr>
                    <th className="py-2 px-3">Step</th>
                    <th className="py-2 px-3 text-right">ML Est (X, Y)</th>
                    <th className="py-2 px-3 text-right">Kalman Est (X, Y)</th>
                    <th className="py-2 px-3 text-right">95% Radius</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1A294B]">
                  {(prediction?.mlForecast ?? []).map((fp, idx) => {
                    const kf = prediction?.kalmanForecast[idx];
                    return (
                      <tr key={fp.stepOffset}>
                        <td className="py-1.5 px-3 text-slate-300">+{fp.stepOffset}</td>
                        <td className="py-1.5 px-3 text-right text-[#22D3EE] tabular-nums">
                          {fp.x.toFixed(1)}, {fp.y.toFixed(1)}
                        </td>
                        <td className="py-1.5 px-3 text-right text-[#9470FF] tabular-nums">
                          {kf ? `${kf.x.toFixed(1)}, ${kf.y.toFixed(1)}` : '-'}
                        </td>
                        <td className="py-1.5 px-3 text-right text-slate-300 tabular-nums">
                          ±{fp.uncertaintyRadiusKm.toFixed(2)} km
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
