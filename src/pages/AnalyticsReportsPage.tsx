import React, { useEffect, useMemo, useState } from 'react';
import { Download, FileText } from 'lucide-react';
import { BarComparisonChart, LineSeriesChart } from '../components/Charts';
import { PATTERN_COLORS, PATTERN_LABELS, shieldApi } from '../services/api';
import type {
  AnalyticsOverviewResponse,
  GeneratedReportRecord,
  TrajectoryPayload,
} from '../types/shieldx';

export const AnalyticsReportsPage: React.FC<{
  overview: AnalyticsOverviewResponse;
  trajectoryData: TrajectoryPayload | null;
}> = ({ overview, trajectoryData }) => {
  const [reports, setReports] = useState<GeneratedReportRecord[]>([]);
  const [exporting, setExporting] = useState<'csv' | 'pdf' | null>(null);

  const loadReports = () => {
    shieldApi.listReports().then(setReports).catch(() => {});
  };

  useEffect(() => {
    loadReports();
  }, []);

  const handleExport = async (fmt: 'csv' | 'pdf') => {
    if (!overview.activeSimulation) return;
    setExporting(fmt);
    try {
      await shieldApi.exportReport(overview.activeSimulation.id, fmt);
      loadReports();
    } finally {
      setExporting(null);
    }
  };

  const velocitySeries = useMemo(() => {
    if (!trajectoryData) return [];
    return trajectoryData.objects.slice(0, 4).map((obj) => {
      const pts = trajectoryData.tracking.filter((t) => t.objectId === obj.id);
      const pat = obj.classification?.predictedClass ?? obj.truePattern;
      return {
        label: obj.callsign,
        color: PATTERN_COLORS[pat],
        values: pts.map((p) => ({ x: p.timestampSec, y: p.estSpeedKmPerSec })),
      };
    });
  }, [trajectoryData]);

  const headingRateSeries = useMemo(() => {
    if (!trajectoryData) return [];
    return trajectoryData.objects.slice(0, 3).map((obj) => {
      const pts = trajectoryData.tracking.filter((t) => t.objectId === obj.id);
      const pat = obj.classification?.predictedClass ?? obj.truePattern;
      const vals = [];
      for (let i = 1; i < pts.length; i++) {
        let dH = pts[i].estHeadingDeg - pts[i - 1].estHeadingDeg;
        while (dH > 180) dH -= 360;
        while (dH < -180) dH += 360;
        vals.push({ x: pts[i].timestampSec, y: Math.abs(dH) });
      }
      return {
        label: obj.callsign,
        color: PATTERN_COLORS[pat],
        values: vals,
      };
    });
  }, [trajectoryData]);

  const patternItems = (['straight', 'curved', 'zigzag', 'irregular', 'random'] as const).map((p) => ({
    label: PATTERN_LABELS[p],
    value: overview.patternDistribution[p] ?? 0,
    color: PATTERN_COLORS[p],
  }));

  const predErrorItems = overview.predictions.map((p) => {
    const obj = overview.activeObjects.find((o) => o.id === p.objectId);
    return {
      label: obj?.callsign ?? p.objectId,
      value: p.mlMaeKm ?? 0,
      secondaryValue: p.kalmanMaeKm ?? 0,
    };
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-display font-semibold text-white tracking-tight">
            Analytics & Simulation Reports
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            Comprehensive telemetry distributions, prediction error benchmarks, and downloadable CSV / PDF reports.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={!overview.activeSimulation || exporting !== null}
            onClick={() => handleExport('csv')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-[#0B1530] border border-[#1A294B] hover:border-[#168BFF] text-slate-200 rounded transition-colors cursor-pointer disabled:opacity-40"
          >
            <Download className="w-3.5 h-3.5" />
            {exporting === 'csv' ? 'Exporting CSV...' : 'Export CSV'}
          </button>
          <button
            type="button"
            disabled={!overview.activeSimulation || exporting !== null}
            onClick={() => handleExport('pdf')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-[#168BFF] hover:bg-[#168BFF]/90 text-white rounded transition-colors cursor-pointer disabled:opacity-40"
          >
            <FileText className="w-3.5 h-3.5" />
            {exporting === 'pdf' ? 'Generating PDF...' : 'Export PDF Report'}
          </button>
        </div>
      </div>

      {/* Summary Stats */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-[#0B1530] border border-[#1A294B] rounded-lg p-4">
          <div className="text-xs text-slate-400">Total Simulations</div>
          <div className="text-xl font-mono font-semibold text-white mt-1">{overview.kpis.totalSimulations}</div>
        </div>
        <div className="bg-[#0B1530] border border-[#1A294B] rounded-lg p-4">
          <div className="text-xs text-slate-400">Objects Tracked</div>
          <div className="text-xl font-mono font-semibold text-[#20D6B0] mt-1">{overview.kpis.totalSimulatedObjects}</div>
        </div>
        <div className="bg-[#0B1530] border border-[#1A294B] rounded-lg p-4">
          <div className="text-xs text-slate-400">Classifier Test Accuracy</div>
          <div className="text-xl font-mono font-semibold text-white mt-1">
            {(overview.modelPerformance.classifier.accuracy * 100).toFixed(1)}%
          </div>
        </div>
        <div className="bg-[#0B1530] border border-[#1A294B] rounded-lg p-4">
          <div className="text-xs text-slate-400">Avg Pipeline Latency</div>
          <div className="text-xl font-mono font-semibold text-[#22D3EE] mt-1">
            {overview.kpis.avgProcessingLatencyMs.toFixed(2)} ms
          </div>
        </div>
      </div>

      {/* Charts Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-[#0B1530] border border-[#1A294B] rounded-lg p-4">
          <LineSeriesChart
            title="Estimated Velocity Over Time (km/s)"
            xLabel="Time (s)"
            yLabel="km/s"
            series={velocitySeries}
            height={210}
          />
        </div>

        <div className="bg-[#0B1530] border border-[#1A294B] rounded-lg p-4">
          <LineSeriesChart
            title="Step Heading Changes Over Time (deg)"
            xLabel="Time (s)"
            yLabel="deg"
            series={headingRateSeries}
            height={210}
          />
        </div>

        <div className="bg-[#0B1530] border border-[#1A294B] rounded-lg p-4 space-y-3">
          <h2 className="text-sm font-semibold text-white">Movement Classification Distribution</h2>
          <BarComparisonChart items={patternItems} />
        </div>

        <div className="bg-[#0B1530] border border-[#1A294B] rounded-lg p-4 space-y-3">
          <h2 className="text-sm font-semibold text-white">
            Active Scenario Prediction Error (ML vs Kalman MAE)
          </h2>
          {predErrorItems.length > 0 ? (
            <BarComparisonChart
              items={predErrorItems}
              primaryLabel="ML Sequence MAE (km)"
              secondaryLabel="Kalman MAE (km)"
              unit=" km"
            />
          ) : (
            <p className="text-xs text-slate-400">No prediction comparisons available yet.</p>
          )}
        </div>
      </div>

      {/* Persisted Reports Table */}
      <div className="bg-[#0B1530] border border-[#1A294B] rounded-lg overflow-hidden">
        <div className="px-4 py-3 border-b border-[#1A294B] text-sm font-semibold text-white">
          Generated Report Archive ({reports.length})
        </div>
        {reports.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-400">
            Click Export CSV or Export PDF Report above to generate and archive an analytical report.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left border-collapse">
              <thead className="bg-[#081024] text-slate-400 border-b border-[#1A294B]">
                <tr>
                  <th className="py-2.5 px-4">Report Title</th>
                  <th className="py-2.5 px-4">Scenario</th>
                  <th className="py-2.5 px-4">Format</th>
                  <th className="py-2.5 px-4">Generated At</th>
                  <th className="py-2.5 px-4 text-right">Download</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1A294B]">
                {reports.map((rep) => (
                  <tr key={rep.id} className="hover:bg-[#0F1D3D]">
                    <td className="py-2.5 px-4 text-white font-medium">{rep.title}</td>
                    <td className="py-2.5 px-4 text-slate-300">{rep.simulationName}</td>
                    <td className="py-2.5 px-4 font-mono uppercase text-[#22D3EE]">{rep.format}</td>
                    <td className="py-2.5 px-4 font-mono text-slate-400">
                      {new Date(rep.createdAt).toLocaleString()}
                    </td>
                    <td className="py-2.5 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => shieldApi.downloadSavedReport(rep)}
                        className="px-3 py-1 text-xs bg-[#050B18] border border-[#1A294B] hover:border-[#168BFF] text-slate-200 rounded cursor-pointer"
                      >
                        Download
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
