import React, { useState } from 'react';
import { Plus, Play, Trash2 } from 'lucide-react';
import { PATTERN_COLORS, PATTERN_LABELS, shieldApi } from '../services/api';
import type {
  MovementPattern,
  NavSection,
  ObjectTrajectoryConfig,
  PresetInfo,
  SimulationSummary,
} from '../types/shieldx';

interface SimulationStudioPageProps {
  presets: PresetInfo[];
  simulations: SimulationSummary[];
  onSimulationCreated: (sim: SimulationSummary, navigateTo?: NavSection) => void;
  onSelectSimulation: (simId: string, navigateTo?: NavSection) => void;
}

const DEFAULT_OBJECT: ObjectTrajectoryConfig = {
  label: 'SIM-NEW',
  pattern: 'zigzag',
  initialX: -55,
  initialY: 0,
  initialAltitudeKm: 7.2,
  speedKmPerSec: 1.45,
  headingDeg: 15,
  zigzagFrequencyHz: 0.095,
  lateralDisplacementKm: 8.5,
  turnRateDegPerSec: 2.4,
  measurementNoiseKm: 0.45,
};

export const SimulationStudioPage: React.FC<SimulationStudioPageProps> = ({
  presets,
  simulations,
  onSimulationCreated,
  onSelectSimulation,
}) => {
  const [name, setName] = useState('Custom Zigzag & Tracking Study');
  const [durationSec, setDurationSec] = useState(60);
  const [samplingHz, setSamplingHz] = useState(1);
  const [noiseKm, setNoiseKm] = useState(0.45);
  const [seed, setSeed] = useState(4242);
  const [objects, setObjects] = useState<ObjectTrajectoryConfig[]>([
    { ...DEFAULT_OBJECT, label: 'SIM-001', pattern: 'zigzag', initialX: -58, initialY: -22, headingDeg: 22 },
    { ...DEFAULT_OBJECT, label: 'SIM-002', pattern: 'straight', initialX: -58, initialY: 26, headingDeg: -10 },
  ]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const runPreset = async (presetKey: string) => {
    setBusy(true);
    setError(null);
    try {
      const sim = await shieldApi.createSimulation({
        presetKey,
        seed: Math.floor(Math.random() * 90000) + 1000,
      });
      onSimulationCreated(sim, 'radar');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to launch preset.');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateCustom = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const sim = await shieldApi.createSimulation({
        name,
        description: 'Custom multi-object synthetic scenario created in Simulation Studio.',
        durationSec,
        samplingHz,
        measurementNoiseKm: noiseKm,
        seed,
        objects: objects.map((o) => ({ ...o, measurementNoiseKm: noiseKm })),
      });
      onSimulationCreated(sim, 'radar');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create custom simulation.');
    } finally {
      setBusy(false);
    }
  };

  const updateObject = (idx: number, patch: Partial<ObjectTrajectoryConfig>) => {
    setObjects((prev) => prev.map((o, i) => (i === idx ? { ...o, ...patch } : o)));
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-display font-semibold text-white tracking-tight">
          Simulation Studio & Scenario Builder
        </h1>
        <p className="text-sm text-slate-400 mt-1">
          Configure synthetic trajectory generators, launch benchmark presets, and pass new scenarios through the Kalman + ML pipeline.
        </p>
      </div>

      {error && (
        <div className="p-3 bg-rose-500/10 border border-rose-500/40 rounded text-xs text-rose-300">
          {error}
        </div>
      )}

      {/* 6 Sample Presets */}
      <div className="space-y-3">
        <h2 className="text-sm font-semibold text-white">Preconfigured Research Scenarios</h2>
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {presets.map((p) => (
            <div
              key={p.key}
              className="bg-[#0B1530] border border-[#1A294B] rounded-lg p-4 flex flex-col justify-between gap-4"
            >
              <div>
                <div className="text-sm font-semibold text-white">{p.label}</div>
                <p className="text-xs text-slate-400 mt-1.5 leading-relaxed">{p.summary}</p>
                <div className="text-[11px] font-mono text-slate-400 mt-2.5">
                  {p.sampleConfig.objects.length} objects · {p.sampleConfig.durationSec}s · {p.sampleConfig.samplingHz} Hz
                </div>
              </div>
              <button
                type="button"
                onClick={() => runPreset(p.key)}
                disabled={busy}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium bg-[#168BFF]/15 border border-[#168BFF]/50 hover:bg-[#168BFF] text-[#22D3EE] hover:text-white rounded transition-colors cursor-pointer disabled:opacity-40"
              >
                <Play className="w-3.5 h-3.5" />
                Run & Analyze Preset
              </button>
            </div>
          ))}
        </div>
      </div>

      {/* Custom Builder */}
      <form onSubmit={handleCreateCustom} className="bg-[#0B1530] border border-[#1A294B] rounded-lg p-5 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#1A294B] pb-3">
          <h2 className="text-sm font-semibold text-white">Custom Multi-Object Scenario</h2>
          <button
            type="submit"
            disabled={busy}
            className="px-4 py-2 text-xs font-medium bg-[#168BFF] hover:bg-[#168BFF]/90 text-white rounded transition-colors cursor-pointer disabled:opacity-40"
          >
            {busy ? 'Generating & Analyzing...' : 'Generate & Run Pipeline'}
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4 text-xs">
          <div className="lg:col-span-2">
            <label className="block text-slate-400 mb-1">Scenario Name</label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full bg-[#050B18] border border-[#1A294B] rounded px-3 py-2 text-white"
            />
          </div>
          <div>
            <label className="block text-slate-400 mb-1">Duration (s)</label>
            <input
              type="number"
              min={15}
              max={180}
              value={durationSec}
              onChange={(e) => setDurationSec(Number(e.target.value))}
              className="w-full bg-[#050B18] border border-[#1A294B] rounded px-3 py-2 font-mono text-white"
            />
          </div>
          <div>
            <label className="block text-slate-400 mb-1">Sampling (Hz)</label>
            <input
              type="number"
              min={0.5}
              max={4}
              step={0.5}
              value={samplingHz}
              onChange={(e) => setSamplingHz(Number(e.target.value))}
              className="w-full bg-[#050B18] border border-[#1A294B] rounded px-3 py-2 font-mono text-white"
            />
          </div>
          <div>
            <label className="block text-slate-400 mb-1">Sensor Noise σ (km)</label>
            <input
              type="number"
              min={0.05}
              max={2.5}
              step={0.05}
              value={noiseKm}
              onChange={(e) => setNoiseKm(Number(e.target.value))}
              className="w-full bg-[#050B18] border border-[#1A294B] rounded px-3 py-2 font-mono text-white"
            />
          </div>
        </div>

        {/* Objects Config List */}
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-300">
              Simulated Objects ({objects.length}/8)
            </span>
            <div className="flex items-center gap-3">
              <label className="text-xs text-slate-400 flex items-center gap-2">
                Seed:
                <input
                  type="number"
                  value={seed}
                  onChange={(e) => setSeed(Number(e.target.value))}
                  className="w-24 bg-[#050B18] border border-[#1A294B] rounded px-2 py-1 font-mono text-white"
                />
              </label>
              <button
                type="button"
                disabled={objects.length >= 8}
                onClick={() =>
                  setObjects((prev) => [
                    ...prev,
                    {
                      ...DEFAULT_OBJECT,
                      label: `SIM-${String(prev.length + 1).padStart(3, '0')}`,
                      initialY: -30 + prev.length * 15,
                    },
                  ])
                }
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs bg-[#050B18] border border-[#1A294B] hover:border-[#168BFF] text-slate-200 rounded cursor-pointer disabled:opacity-40"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Object
              </button>
            </div>
          </div>

          <div className="space-y-2.5">
            {objects.map((obj, idx) => (
              <div
                key={idx}
                className="p-3 bg-[#050B18] border border-[#1A294B] rounded grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-3 items-end text-xs"
              >
                <div>
                  <label className="block text-slate-500 mb-1">Callsign</label>
                  <input
                    type="text"
                    value={obj.label}
                    onChange={(e) => updateObject(idx, { label: e.target.value })}
                    className="w-full bg-[#0B1530] border border-[#1A294B] rounded px-2 py-1.5 font-mono text-white"
                  />
                </div>
                <div>
                  <label className="block text-slate-500 mb-1">Pattern</label>
                  <select
                    value={obj.pattern}
                    onChange={(e) => updateObject(idx, { pattern: e.target.value as MovementPattern })}
                    className="w-full bg-[#0B1530] border border-[#1A294B] rounded px-2 py-1.5 text-white"
                  >
                    {(['zigzag', 'straight', 'curved', 'irregular', 'random'] as MovementPattern[]).map((pat) => (
                      <option key={pat} value={pat}>
                        {PATTERN_LABELS[pat]}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-slate-500 mb-1">Start X / Y (km)</label>
                  <div className="flex gap-1">
                    <input
                      type="number"
                      value={obj.initialX}
                      onChange={(e) => updateObject(idx, { initialX: Number(e.target.value) })}
                      className="w-1/2 bg-[#0B1530] border border-[#1A294B] rounded px-1.5 py-1.5 font-mono text-white"
                    />
                    <input
                      type="number"
                      value={obj.initialY}
                      onChange={(e) => updateObject(idx, { initialY: Number(e.target.value) })}
                      className="w-1/2 bg-[#0B1530] border border-[#1A294B] rounded px-1.5 py-1.5 font-mono text-white"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-slate-500 mb-1">Speed (km/s)</label>
                  <input
                    type="number"
                    step={0.1}
                    min={0.2}
                    max={3.5}
                    value={obj.speedKmPerSec}
                    onChange={(e) => updateObject(idx, { speedKmPerSec: Number(e.target.value) })}
                    className="w-full bg-[#0B1530] border border-[#1A294B] rounded px-2 py-1.5 font-mono text-white"
                  />
                </div>
                <div>
                  <label className="block text-slate-500 mb-1">Heading (°)</label>
                  <input
                    type="number"
                    value={obj.headingDeg}
                    onChange={(e) => updateObject(idx, { headingDeg: Number(e.target.value) })}
                    className="w-full bg-[#0B1530] border border-[#1A294B] rounded px-2 py-1.5 font-mono text-white"
                  />
                </div>
                <div>
                  <label className="block text-slate-500 mb-1">Zigzag Freq (Hz)</label>
                  <input
                    type="number"
                    step={0.01}
                    min={0.03}
                    max={0.25}
                    value={obj.zigzagFrequencyHz}
                    disabled={obj.pattern !== 'zigzag'}
                    onChange={(e) => updateObject(idx, { zigzagFrequencyHz: Number(e.target.value) })}
                    className="w-full bg-[#0B1530] border border-[#1A294B] rounded px-2 py-1.5 font-mono text-white disabled:opacity-40"
                  />
                </div>
                <div>
                  <label className="block text-slate-500 mb-1">Lateral Disp (km)</label>
                  <input
                    type="number"
                    step={0.5}
                    min={1}
                    max={20}
                    value={obj.lateralDisplacementKm}
                    disabled={obj.pattern !== 'zigzag'}
                    onChange={(e) => updateObject(idx, { lateralDisplacementKm: Number(e.target.value) })}
                    className="w-full bg-[#0B1530] border border-[#1A294B] rounded px-2 py-1.5 font-mono text-white disabled:opacity-40"
                  />
                </div>
                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={objects.length <= 1}
                    onClick={() => setObjects((prev) => prev.filter((_, i) => i !== idx))}
                    className="p-2 text-slate-400 hover:text-rose-400 border border-[#1A294B] rounded cursor-pointer disabled:opacity-30"
                    aria-label="Remove object"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      </form>

      {/* Saved Simulations Comparison & Replay Table */}
      <div className="bg-[#0B1530] border border-[#1A294B] rounded-lg overflow-hidden">
        <div className="px-4 py-3 border-b border-[#1A294B] text-sm font-semibold text-white">
          Stored Simulations & Replay Archive ({simulations.length})
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left border-collapse">
            <thead className="bg-[#081024] text-slate-400 border-b border-[#1A294B]">
              <tr>
                <th className="py-2.5 px-4">Scenario Name</th>
                <th className="py-2.5 px-4">Objects</th>
                <th className="py-2.5 px-4">Duration</th>
                <th className="py-2.5 px-4">Noise σ</th>
                <th className="py-2.5 px-4">Seed</th>
                <th className="py-2.5 px-4">Status</th>
                <th className="py-2.5 px-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1A294B]">
              {simulations.map((s) => (
                <tr key={s.id} className="hover:bg-[#0F1D3D]">
                  <td className="py-2.5 px-4 font-medium text-white">{s.name}</td>
                  <td className="py-2.5 px-4 font-mono text-slate-300">{s.objectCount}</td>
                  <td className="py-2.5 px-4 font-mono text-slate-300">{s.durationSec}s @ {s.samplingHz}Hz</td>
                  <td className="py-2.5 px-4 font-mono text-slate-300">{s.measurementNoiseKm} km</td>
                  <td className="py-2.5 px-4 font-mono text-slate-400">{s.seed}</td>
                  <td className="py-2.5 px-4 font-mono text-slate-300 capitalize">{s.status}</td>
                  <td className="py-2.5 px-4 text-right">
                    <button
                      type="button"
                      onClick={() => onSelectSimulation(s.id, 'radar')}
                      className="px-3 py-1 text-xs bg-[#168BFF]/15 border border-[#168BFF]/40 text-[#22D3EE] hover:bg-[#168BFF] hover:text-white rounded transition-colors cursor-pointer"
                    >
                      Load & Replay
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
