import React, { useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { shieldApi } from '../services/api';
import type { SimulationSummary, SystemStatusResponse } from '../types/shieldx';

export const SettingsPage: React.FC<{
  systemStatus: SystemStatusResponse | null;
  onRefreshSystem: () => void;
  onDemoReset: (sims: SimulationSummary[]) => void;
}> = ({ systemStatus, onRefreshSystem, onDemoReset }) => {
  const [threshold, setThreshold] = useState(systemStatus?.anomalyThreshold ?? 0.575);
  const [saving, setSaving] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const handleSaveThreshold = async () => {
    setSaving(true);
    setNotice(null);
    try {
      const res = await shieldApi.updateSettings(threshold);
      setThreshold(res.anomalyThreshold);
      onRefreshSystem();
      setNotice(`Anomaly detection threshold updated to ${res.anomalyThreshold.toFixed(3)}.`);
    } finally {
      setSaving(false);
    }
  };

  const handleResetDemo = async () => {
    setResetting(true);
    setNotice(null);
    try {
      const res = await shieldApi.resetDemoData();
      onDemoReset(res.simulations);
      onRefreshSystem();
      setNotice('Demo database reset and default synthetic scenarios regenerated.');
    } finally {
      setResetting(false);
    }
  };

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h1 className="text-2xl font-display font-semibold text-white tracking-tight">
          System Configuration & Storage
        </h1>
        <p className="text-sm text-slate-400 mt-1">
          Manage Isolation Forest threshold calibration, SQLite persistence state, and synthetic demo data.
        </p>
      </div>

      {notice && (
        <div className="p-3 bg-[#20D6B0]/10 border border-[#20D6B0]/40 rounded text-xs text-[#20D6B0]">
          {notice}
        </div>
      )}

      {/* Anomaly Calibration */}
      <div className="bg-[#0B1530] border border-[#1A294B] rounded-lg p-5 space-y-4">
        <h2 className="text-sm font-semibold text-white">Isolation Forest Anomaly Threshold</h2>
        <p className="text-xs text-slate-400 leading-relaxed">
          Adjust the score cutoff above which sliding trajectory windows are flagged as statistically anomalous.
          Default calibration uses the 95th percentile on nominal straight/curved flights.
        </p>
        <div className="flex flex-wrap items-center gap-4">
          <input
            type="range"
            min={0.45}
            max={0.8}
            step={0.005}
            value={threshold}
            onChange={(e) => setThreshold(Number(e.target.value))}
            className="flex-1 min-w-[200px] accent-[#168BFF] cursor-pointer"
          />
          <span className="font-mono text-sm text-[#22D3EE] w-16 text-right tabular-nums">
            {threshold.toFixed(3)}
          </span>
          <button
            type="button"
            onClick={handleSaveThreshold}
            disabled={saving}
            className="px-4 py-2 text-xs font-medium bg-[#168BFF] hover:bg-[#168BFF]/90 text-white rounded transition-colors cursor-pointer disabled:opacity-40"
          >
            {saving ? 'Applying...' : 'Apply Threshold'}
          </button>
        </div>
      </div>

      {/* Database & AI Intelligence Status */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="bg-[#0B1530] border border-[#1A294B] rounded-lg p-5 space-y-3">
          <h2 className="text-sm font-semibold text-white">Persistent SQLite Storage</h2>
          <div className="divide-y divide-[#1A294B] text-xs font-mono">
            <div className="py-2 flex justify-between">
              <span className="text-slate-400">Simulations</span>
              <span className="text-white">{systemStatus?.dbStats.simulations ?? 0}</span>
            </div>
            <div className="py-2 flex justify-between">
              <span className="text-slate-400">Simulated Objects</span>
              <span className="text-white">{systemStatus?.dbStats.objects ?? 0}</span>
            </div>
            <div className="py-2 flex justify-between">
              <span className="text-slate-400">Stored Trajectory Points</span>
              <span className="text-white">{systemStatus?.dbStats.trajectoryPoints ?? 0}</span>
            </div>
            <div className="py-2 flex justify-between">
              <span className="text-slate-400">Anomaly Records</span>
              <span className="text-white">{systemStatus?.dbStats.anomalies ?? 0}</span>
            </div>
            <div className="py-2 flex justify-between">
              <span className="text-slate-400">Archived Reports</span>
              <span className="text-white">{systemStatus?.dbStats.reports ?? 0}</span>
            </div>
          </div>
        </div>

        <div className="bg-[#0B1530] border border-[#1A294B] rounded-lg p-5 space-y-4 flex flex-col justify-between">
          <div className="space-y-3">
            <h2 className="text-sm font-semibold text-white">Runtime Environment & Reset</h2>
            <div className="text-xs space-y-2 text-slate-300">
              <div className="flex justify-between font-mono">
                <span className="text-slate-400">ML Pipelines:</span>
                <span className="text-[#20D6B0]">
                  {systemStatus?.ready ? '● Operational' : 'Initializing'}
                </span>
              </div>
              <div className="flex justify-between font-mono">
                <span className="text-slate-400">Gemini Assistant:</span>
                <span className={systemStatus?.geminiConfigured ? 'text-[#20D6B0]' : 'text-amber-400'}>
                  {systemStatus?.geminiConfigured ? '● Configured (Server-Side)' : '○ Secret Not Set'}
                </span>
              </div>
            </div>
            <p className="text-xs text-slate-400 leading-relaxed">
              Resetting demo data clears stored simulations and regenerates the three default synthetic benchmark scenarios.
            </p>
          </div>

          <button
            type="button"
            onClick={handleResetDemo}
            disabled={resetting}
            className="inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium bg-[#050B18] border border-amber-500/40 text-amber-300 hover:bg-amber-500/15 rounded transition-colors cursor-pointer disabled:opacity-40"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            {resetting ? 'Resetting Demo Data...' : 'Reset Demo Data'}
          </button>
        </div>
      </div>
    </div>
  );
};
