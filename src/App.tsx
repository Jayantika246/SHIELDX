import { useCallback, useEffect, useRef, useState } from 'react';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Layout } from './components/Layout';
import { AnalyticsReportsPage } from './pages/AnalyticsReportsPage';
import { AnomalyDetectionPage } from './pages/AnomalyDetectionPage';
import { LiveRadarPage } from './pages/LiveRadarPage';
import { ModelPerformancePage } from './pages/ModelPerformancePage';
import { MotionAnalysisPage } from './pages/MotionAnalysisPage';
import { OverviewPage } from './pages/OverviewPage';
import { PredictionLabPage } from './pages/PredictionLabPage';
import { SettingsPage } from './pages/SettingsPage';
import { SimulationStudioPage } from './pages/SimulationStudioPage';
import { TrajectoryIntelligencePage } from './pages/TrajectoryIntelligencePage';
import { shieldApi } from './services/api';
import type {
  AnalyticsOverviewResponse,
  ModelPerformanceBundle,
  NavSection,
  PresetInfo,
  SimulationSummary,
  SystemStatusResponse,
  TrajectoryPayload,
} from './types/shieldx';

function ShieldXShell() {
  const [activeNav, setActiveNav] = useState<NavSection>('overview');
  const [systemStatus, setSystemStatus] = useState<SystemStatusResponse | null>(null);
  const [overview, setOverview] = useState<AnalyticsOverviewResponse | null>(null);
  const [trajectoryData, setTrajectoryData] = useState<TrajectoryPayload | null>(null);
  const [presets, setPresets] = useState<PresetInfo[]>([]);
  const [activeSimId, setActiveSimId] = useState<string | undefined>(undefined);
  const [selectedObjectId, setSelectedObjectId] = useState<string | null>(null);
  const [wsConnected, setWsConnected] = useState(false);
  const [bootError, setBootError] = useState<string | null>(null);

  const activeSimIdRef = useRef<string | undefined>(undefined);
  activeSimIdRef.current = activeSimId;

  const refreshAll = useCallback(async (simIdOverride?: string) => {
    try {
      const [sys, ov, presetList] = await Promise.all([
        shieldApi.getSystemStatus(),
        shieldApi.getOverview(simIdOverride ?? activeSimIdRef.current),
        shieldApi.getPresets(),
      ]);
      setSystemStatus(sys);
      setOverview(ov);
      setPresets(presetList);

      const targetSimId = ov.activeSimulation?.id;
      if (targetSimId) {
        setActiveSimId(targetSimId);
        const traj = await shieldApi.getTrajectory(targetSimId, false);
        setTrajectoryData(traj);
        setSelectedObjectId((prev) =>
          prev && traj.objects.some((o) => o.id === prev) ? prev : traj.objects[0]?.id ?? null,
        );
      }
      setBootError(null);
    } catch (err) {
      setBootError(err instanceof Error ? err.message : 'Unable to reach SHIELD-X backend.');
    }
  }, []);

  const refreshTrajectoryOnly = useCallback(async (simId: string) => {
    try {
      const [traj, ov] = await Promise.all([
        shieldApi.getTrajectory(simId, false),
        shieldApi.getOverview(simId),
      ]);
      setTrajectoryData(traj);
      setOverview(ov);
    } catch {
      // Ignore transient polling error during tick
    }
  }, []);

  useEffect(() => {
    refreshAll();
  }, [refreshAll]);

  // WebSocket real-time simulation streaming
  useEffect(() => {
    let ws: WebSocket | null = null;
    let reconnectTimer: number | null = null;
    let disposed = false;

    const connect = () => {
      if (disposed) return;
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      ws = new WebSocket(`${proto}//${window.location.host}/ws`);

      ws.onopen = () => {
        setWsConnected(true);
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data) as {
            type: string;
            simulationId?: string;
            currentStep?: number;
          };
          if (msg.type === 'system:ready') {
            refreshAll();
          } else if (
            (msg.type === 'simulation:tick' || msg.type === 'simulation:state') &&
            msg.simulationId &&
            msg.simulationId === activeSimIdRef.current
          ) {
            refreshTrajectoryOnly(msg.simulationId);
          }
        } catch {
          // Ignore malformed frame
        }
      };

      ws.onclose = () => {
        setWsConnected(false);
        if (!disposed) {
          reconnectTimer = window.setTimeout(connect, 2000);
        }
      };

      ws.onerror = () => {
        ws?.close();
      };
    };

    connect();
    return () => {
      disposed = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      ws?.close();
    };
  }, [refreshAll, refreshTrajectoryOnly]);

  const handleSelectSimulation = async (simId: string, navigateTo?: NavSection) => {
    setActiveSimId(simId);
    await refreshAll(simId);
    if (navigateTo) setActiveNav(navigateTo);
  };

  const handlePlay = async (speed?: number) => {
    const id = overview?.activeSimulation?.id;
    if (!id) return;
    await shieldApi.runSimulation(id, speed);
    await refreshTrajectoryOnly(id);
  };

  const handlePause = async () => {
    const id = overview?.activeSimulation?.id;
    if (!id) return;
    await shieldApi.pauseSimulation(id);
    await refreshTrajectoryOnly(id);
  };

  const handleReset = async () => {
    const id = overview?.activeSimulation?.id;
    if (!id) return;
    await shieldApi.resetSimulation(id);
    await refreshTrajectoryOnly(id);
  };

  const handleReplay = async () => {
    const id = overview?.activeSimulation?.id;
    if (!id) return;
    await shieldApi.resetSimulation(id);
    await shieldApi.runSimulation(id);
    await refreshTrajectoryOnly(id);
  };

  const handleSeekStep = async (step: number) => {
    const id = overview?.activeSimulation?.id;
    if (!id) return;
    await shieldApi.stepSimulation(id, step);
    await refreshTrajectoryOnly(id);
  };

  const handleSimulationCreated = async (sim: SimulationSummary, navigateTo?: NavSection) => {
    setActiveSimId(sim.id);
    await refreshAll(sim.id);
    if (navigateTo) setActiveNav(navigateTo);
  };

  const handleRetrained = (perf: ModelPerformanceBundle) => {
    setOverview((prev) => (prev ? { ...prev, modelPerformance: perf } : prev));
  };

  if (bootError && !overview) {
    return (
      <div className="min-h-screen bg-[#050B18] text-slate-100 flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-[#0B1530] border border-[#1A294B] rounded-lg p-6 space-y-4">
          <h1 className="text-lg font-display font-semibold text-white">SHIELD-X Backend Connection</h1>
          <p className="text-xs text-rose-300">{bootError}</p>
          <button
            type="button"
            onClick={() => refreshAll()}
            className="px-4 py-2 text-xs font-medium bg-[#168BFF] text-white rounded cursor-pointer"
          >
            Retry Connection
          </button>
        </div>
      </div>
    );
  }

  if (!overview || !systemStatus?.ready) {
    return (
      <div className="min-h-screen bg-[#050B18] text-slate-100 flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-[#0B1530] border border-[#1A294B] rounded-lg p-6 space-y-3">
          <div className="text-base font-display font-semibold text-white">
            Initializing SHIELD-X Analytical Pipelines
          </div>
          <p className="text-xs text-slate-400 leading-relaxed">
            Preparing SQLite schema, training and evaluating Random Forest motion classifier, Isolation Forest anomaly
            detector, and multi-horizon trajectory predictor...
          </p>
          <div className="h-1.5 bg-[#050B18] rounded overflow-hidden">
            <div className="h-full w-2/3 bg-[#168BFF] animate-pulse rounded" />
          </div>
        </div>
      </div>
    );
  }

  const objects = trajectoryData?.objects ?? overview.activeObjects;

  return (
    <Layout
      activeNav={activeNav}
      onSelectNav={setActiveNav}
      activeSimulation={overview.activeSimulation}
      simulations={overview.simulations}
      onSelectSimulation={(id) => handleSelectSimulation(id)}
      wsConnected={wsConnected}
      recentAlerts={overview.allAnomalies}
    >
      {activeNav === 'overview' && (
        <OverviewPage
          overview={overview}
          trajectoryData={trajectoryData}
          selectedObjectId={selectedObjectId}
          geminiConfigured={systemStatus.geminiConfigured}
          onSelectObject={setSelectedObjectId}
          onSelectSimulation={(id) => handleSelectSimulation(id)}
          onNavigate={setActiveNav}
          onPlay={handlePlay}
          onPause={handlePause}
          onReset={handleReset}
          onReplay={handleReplay}
          onSeekStep={handleSeekStep}
        />
      )}

      {activeNav === 'radar' && (
        <LiveRadarPage
          simulation={overview.activeSimulation}
          trajectoryData={trajectoryData}
          selectedObjectId={selectedObjectId}
          onSelectObject={setSelectedObjectId}
          onPlay={handlePlay}
          onPause={handlePause}
          onReset={handleReset}
          onReplay={handleReplay}
          onSeekStep={handleSeekStep}
        />
      )}

      {activeNav === 'trajectory' && (
        <TrajectoryIntelligencePage
          simulation={overview.activeSimulation}
          objects={objects}
          selectedObjectId={selectedObjectId}
          geminiConfigured={systemStatus.geminiConfigured}
          onSelectObject={setSelectedObjectId}
        />
      )}

      {activeNav === 'motion' && (
        <MotionAnalysisPage
          objects={objects}
          selectedObjectId={selectedObjectId}
          onSelectObject={setSelectedObjectId}
        />
      )}

      {activeNav === 'prediction' && (
        <PredictionLabPage
          objects={objects}
          selectedObjectId={selectedObjectId}
          onSelectObject={setSelectedObjectId}
        />
      )}

      {activeNav === 'anomaly' && (
        <AnomalyDetectionPage
          simulation={overview.activeSimulation}
          objects={objects}
          anomalies={trajectoryData?.anomalies ?? overview.recentEvents}
          detectorMetrics={overview.modelPerformance.anomalyDetector}
          geminiConfigured={systemStatus.geminiConfigured}
        />
      )}

      {activeNav === 'studio' && (
        <SimulationStudioPage
          presets={presets}
          simulations={overview.simulations}
          onSimulationCreated={handleSimulationCreated}
          onSelectSimulation={(id, nav) => handleSelectSimulation(id, nav)}
        />
      )}

      {activeNav === 'reports' && (
        <AnalyticsReportsPage overview={overview} trajectoryData={trajectoryData} />
      )}

      {activeNav === 'models' && (
        <ModelPerformancePage
          performance={overview.modelPerformance}
          onRetrained={handleRetrained}
        />
      )}

      {activeNav === 'settings' && (
        <SettingsPage
          systemStatus={systemStatus}
          onRefreshSystem={() => refreshAll()}
          onDemoReset={(sims) => {
            if (sims[0]) handleSelectSimulation(sims[0].id);
            else refreshAll();
          }}
        />
      )}
    </Layout>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <ShieldXShell />
    </ErrorBoundary>
  );
}
