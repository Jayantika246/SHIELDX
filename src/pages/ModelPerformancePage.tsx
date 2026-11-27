import React, { useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { BarComparisonChart, ConfusionMatrixHeatmap, LineSeriesChart } from '../components/Charts';
import { PATTERN_LABELS, shieldApi } from '../services/api';
import type { ModelPerformanceBundle } from '../types/shieldx';

export const ModelPerformancePage: React.FC<{
  performance: ModelPerformanceBundle;
  onRetrained: (next: ModelPerformanceBundle) => void;
}> = ({ performance, onRetrained }) => {
  const [retraining, setRetraining] = useState(false);

  const handleRetrain = async () => {
    setRetraining(true);
    try {
      const res = await shieldApi.retrainModels();
      onRetrained(res.performance);
    } finally {
      setRetraining(false);
    }
  };

  const { classifier, anomalyDetector, predictor } = performance;

  const horizonSeries = [
    {
      label: 'Kalman State-Space MAE (km)',
      color: '#9470FF',
      dashed: true,
      values: predictor.horizonErrors.map((h) => ({ x: h.step, y: h.kalmanMaeKm })),
    },
    {
      label: 'ML Sequence Regressor MAE (km)',
      color: '#22D3EE',
      values: predictor.horizonErrors.map((h) => ({ x: h.step, y: h.mlMaeKm })),
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-display font-semibold text-white tracking-tight">
            ML Model Evaluation & Performance
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            All metrics below are computed on strictly held-out synthetic test splits, never on training samples.
          </p>
        </div>

        <button
          type="button"
          onClick={handleRetrain}
          disabled={retraining}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-[#168BFF] hover:bg-[#168BFF]/90 text-white rounded transition-colors cursor-pointer disabled:opacity-40"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${retraining ? 'animate-spin' : ''}`} />
          {retraining ? 'Training & Evaluating...' : 'Retrain & Re-Evaluate All Models'}
        </button>
      </div>

      {/* 1. Movement Pattern Classifier */}
      <div className="bg-[#0B1530] border border-[#1A294B] rounded-lg p-5 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#1A294B] pb-3">
          <div>
            <h2 className="text-base font-semibold text-white">{classifier.modelName}</h2>
            <p className="text-xs font-mono text-slate-400 mt-0.5">
              Train: {classifier.trainSamples} · Val: {classifier.validationSamples} · Held-Out Test: {classifier.testSamples}
            </p>
          </div>
          <span className={`text-xs font-mono ${classifier.trained ? 'text-[#20D6B0]' : 'text-rose-400'}`}>
            {classifier.trained ? '● Trained & Verified' : '✖ Not Trained'}
          </span>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="p-3 bg-[#050B18] border border-[#1A294B] rounded">
            <div className="text-xs text-slate-400">Held-Out Accuracy</div>
            <div className="text-xl font-mono font-semibold text-[#20D6B0] mt-1">
              {(classifier.accuracy * 100).toFixed(2)}%
            </div>
          </div>
          <div className="p-3 bg-[#050B18] border border-[#1A294B] rounded">
            <div className="text-xs text-slate-400">Macro Precision</div>
            <div className="text-xl font-mono font-semibold text-white mt-1">
              {(classifier.macroPrecision * 100).toFixed(2)}%
            </div>
          </div>
          <div className="p-3 bg-[#050B18] border border-[#1A294B] rounded">
            <div className="text-xs text-slate-400">Macro Recall</div>
            <div className="text-xl font-mono font-semibold text-white mt-1">
              {(classifier.macroRecall * 100).toFixed(2)}%
            </div>
          </div>
          <div className="p-3 bg-[#050B18] border border-[#1A294B] rounded">
            <div className="text-xs text-slate-400">Macro F1 Score</div>
            <div className="text-xl font-mono font-semibold text-[#22D3EE] mt-1">
              {(classifier.macroF1 * 100).toFixed(2)}%
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-7">
            <h3 className="text-xs font-medium text-slate-300 mb-2">
              5x5 Held-Out Test Confusion Matrix
            </h3>
            <ConfusionMatrixHeatmap classes={classifier.classes} matrix={classifier.confusionMatrix} />
          </div>

          <div className="lg:col-span-5">
            <h3 className="text-xs font-medium text-slate-300 mb-2">Per-Class Test Metrics</h3>
            <table className="w-full text-xs font-mono border-collapse border border-[#1A294B]">
              <thead className="bg-[#081024] text-slate-400 border-b border-[#1A294B]">
                <tr>
                  <th className="py-2 px-3 text-left">Class</th>
                  <th className="py-2 px-3 text-right">Prec</th>
                  <th className="py-2 px-3 text-right">Rec</th>
                  <th className="py-2 px-3 text-right">F1</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1A294B]">
                {classifier.classes.map((cls) => {
                  const m = classifier.perClass[cls];
                  return (
                    <tr key={cls}>
                      <td className="py-2 px-3 text-slate-200">{PATTERN_LABELS[cls]}</td>
                      <td className="py-2 px-3 text-right text-slate-300">{(m.precision * 100).toFixed(1)}%</td>
                      <td className="py-2 px-3 text-right text-slate-300">{(m.recall * 100).toFixed(1)}%</td>
                      <td className="py-2 px-3 text-right text-[#22D3EE]">{(m.f1 * 100).toFixed(1)}%</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* 2 & 3. Anomaly Detector & Trajectory Predictor */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-[#0B1530] border border-[#1A294B] rounded-lg p-5 space-y-4">
          <div className="border-b border-[#1A294B] pb-3 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-white">{anomalyDetector.modelName}</h2>
              <div className="text-xs font-mono text-slate-400 mt-0.5">
                Baseline Train: {anomalyDetector.trainSamples} · Test: {anomalyDetector.testSamples} · Threshold: {anomalyDetector.threshold.toFixed(4)}
              </div>
            </div>
            <span className="text-xs font-mono text-[#20D6B0]">
              F1 {(anomalyDetector.f1 * 100).toFixed(1)}%
            </span>
          </div>

          <div className="grid grid-cols-3 gap-3 text-xs">
            <div className="p-2.5 bg-[#050B18] border border-[#1A294B] rounded">
              <div className="text-slate-400">Precision</div>
              <div className="font-mono font-semibold text-white mt-0.5">
                {(anomalyDetector.precision * 100).toFixed(1)}%
              </div>
            </div>
            <div className="p-2.5 bg-[#050B18] border border-[#1A294B] rounded">
              <div className="text-slate-400">Recall</div>
              <div className="font-mono font-semibold text-white mt-0.5">
                {(anomalyDetector.recall * 100).toFixed(1)}%
              </div>
            </div>
            <div className="p-2.5 bg-[#050B18] border border-[#1A294B] rounded">
              <div className="text-slate-400">False Pos Rate</div>
              <div className="font-mono font-semibold text-amber-400 mt-0.5">
                {(anomalyDetector.falsePositiveRate * 100).toFixed(2)}%
              </div>
            </div>
          </div>

          <BarComparisonChart
            items={anomalyDetector.scoreDistribution.map((b) => ({
              label: `Score ${b.bucket}`,
              value: b.nominalCount,
              secondaryValue: b.anomalousCount,
              color: '#20D6B0',
            }))}
            primaryLabel="Nominal Test Count"
            secondaryLabel="Anomalous Test Count"
          />
        </div>

        <div className="bg-[#0B1530] border border-[#1A294B] rounded-lg p-5 space-y-4">
          <div className="border-b border-[#1A294B] pb-3 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-white">{predictor.modelName}</h2>
              <div className="text-xs font-mono text-slate-400 mt-0.5">
                Train Windows: {predictor.trainWindows} · Held-Out Windows: {predictor.testWindows}
              </div>
            </div>
            <span className="text-xs font-mono text-[#22D3EE]">
              {predictor.horizonSteps}-step Horizon
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div className="p-2.5 bg-[#050B18] border border-[#1A294B] rounded">
              <div className="text-slate-400">ML MAE</div>
              <div className="font-mono font-semibold text-[#22D3EE] mt-0.5">
                {predictor.mlOverallMaeKm.toFixed(3)} km
              </div>
            </div>
            <div className="p-2.5 bg-[#050B18] border border-[#1A294B] rounded">
              <div className="text-slate-400">ML RMSE</div>
              <div className="font-mono font-semibold text-[#22D3EE] mt-0.5">
                {predictor.mlOverallRmseKm.toFixed(3)} km
              </div>
            </div>
            <div className="p-2.5 bg-[#050B18] border border-[#1A294B] rounded">
              <div className="text-slate-400">Kalman MAE</div>
              <div className="font-mono font-semibold text-[#9470FF] mt-0.5">
                {predictor.kalmanOverallMaeKm.toFixed(3)} km
              </div>
            </div>
            <div className="p-2.5 bg-[#050B18] border border-[#1A294B] rounded">
              <div className="text-slate-400">Kalman RMSE</div>
              <div className="font-mono font-semibold text-[#9470FF] mt-0.5">
                {predictor.kalmanOverallRmseKm.toFixed(3)} km
              </div>
            </div>
          </div>

          <LineSeriesChart
            title="Forecast Error Across Horizons (Held-Out Windows)"
            xLabel="Horizon Step (+k)"
            yLabel="MAE (km)"
            series={horizonSeries}
            height={195}
          />
        </div>
      </div>
    </div>
  );
};
