import type {
  AnalyticsOverviewResponse,
  AnomalyEventResult,
  GeneratedReportRecord,
  ModelPerformanceBundle,
  MotionClassificationResult,
  MovementPattern,
  PredictionComparisonResult,
  PresetInfo,
  SimulatedObjectSummary,
  SimulationConfig,
  SimulationSummary,
  SystemStatusResponse,
  TrackingStateRecord,
  TrajectoryPayload,
  TrajectoryPointRecord,
} from '../types/shieldx';

async function apiJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
    ...init,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((data as { error?: string }).error || `Request failed (${res.status})`);
  }
  return data as T;
}

export const shieldApi = {
  getSystemStatus: () => apiJson<SystemStatusResponse>('/api/system/status'),
  getOverview: (simulationId?: string) =>
    apiJson<AnalyticsOverviewResponse>(
      simulationId ? `/api/analytics/overview?simulationId=${encodeURIComponent(simulationId)}` : '/api/analytics/overview',
    ),
  getPresets: () => apiJson<PresetInfo[]>('/api/presets'),
  listSimulations: () => apiJson<SimulationSummary[]>('/api/simulations'),
  createSimulation: (config: SimulationConfig | { presetKey: string; name?: string; seed?: number; startAtStepZero?: boolean }) =>
    apiJson<SimulationSummary>('/api/simulations', {
      method: 'POST',
      body: JSON.stringify(config),
    }),
  runSimulation: (id: string, speed?: number) =>
    apiJson<SimulationSummary>(`/api/simulations/${encodeURIComponent(id)}/run`, {
      method: 'POST',
      body: JSON.stringify({ speed }),
    }),
  pauseSimulation: (id: string) =>
    apiJson<SimulationSummary>(`/api/simulations/${encodeURIComponent(id)}/pause`, { method: 'POST' }),
  resetSimulation: (id: string) =>
    apiJson<SimulationSummary>(`/api/simulations/${encodeURIComponent(id)}/reset`, { method: 'POST' }),
  stepSimulation: (id: string, step: number) =>
    apiJson<SimulationSummary>(`/api/simulations/${encodeURIComponent(id)}/step`, {
      method: 'POST',
      body: JSON.stringify({ step }),
    }),
  getTrajectory: (id: string, full = false) =>
    apiJson<TrajectoryPayload>(`/api/simulations/${encodeURIComponent(id)}/trajectory${full ? '?full=true' : ''}`),
  getObjectHistory: (objectId: string) =>
    apiJson<{
      object: SimulatedObjectSummary;
      points: TrajectoryPointRecord[];
      tracking: TrackingStateRecord[];
      prediction: PredictionComparisonResult | null;
      anomalies: AnomalyEventResult[];
    }>(`/api/objects/${encodeURIComponent(objectId)}/history`),
  analyzeMotion: (payload: { objectId?: string; points?: Array<{ x: number; y: number; t: number }> }) =>
    apiJson<Omit<MotionClassificationResult, 'simulationId' | 'objectId' | 'createdAt'>>('/api/analysis/motion', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  computePrediction: (objectId: string, baseStepIndex?: number, horizonSteps = 10) =>
    apiJson<PredictionComparisonResult>('/api/analysis/prediction', {
      method: 'POST',
      body: JSON.stringify({ objectId, baseStepIndex, horizonSteps }),
    }),
  analyzeAnomaly: (payload: { objectId?: string; points?: Array<{ x: number; y: number; t: number }> }) =>
    apiJson<Omit<AnomalyEventResult, 'simulationId' | 'objectId' | 'stepIndex' | 'timestampSec' | 'createdAt'>>(
      '/api/analysis/anomaly',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    ),
  getModelPerformance: () => apiJson<ModelPerformanceBundle>('/api/models/performance'),
  retrainModels: () => apiJson<{ ok: boolean; performance: ModelPerformanceBundle }>('/api/system/retrain', { method: 'POST' }),
  resetDemoData: () => apiJson<{ ok: boolean; simulations: SimulationSummary[] }>('/api/system/reset-demo', { method: 'POST' }),
  updateSettings: (anomalyThreshold: number) =>
    apiJson<{ ok: boolean; anomalyThreshold: number }>('/api/system/settings', {
      method: 'POST',
      body: JSON.stringify({ anomalyThreshold }),
    }),
  listReports: () => apiJson<GeneratedReportRecord[]>('/api/reports'),
  exportReport: async (simulationId: string, format: 'csv' | 'pdf') => {
    const res = await fetch('/api/reports/export', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ simulationId, format }),
    });
    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      throw new Error((errData as { error?: string }).error || 'Export failed');
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `shieldx-${simulationId}.${format}`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  },
  downloadSavedReport: async (report: GeneratedReportRecord) => {
    const res = await fetch(`/api/reports/${encodeURIComponent(report.id)}/download`);
    if (!res.ok) throw new Error('Failed to download saved report');
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `shieldx-${report.simulationId}.${report.format}`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  },
  askAssistant: (question: string, simulationId?: string) =>
    apiJson<{ available: boolean; model: string; answer: string; error?: string }>('/api/assistant/analyze', {
      method: 'POST',
      body: JSON.stringify({ question, simulationId }),
    }),
};

export const PATTERN_COLORS: Record<MovementPattern, string> = {
  straight: '#20D6B0',
  curved: '#168BFF',
  zigzag: '#22D3EE',
  irregular: '#F59E0B',
  random: '#9470FF',
};

export const PATTERN_LABELS: Record<MovementPattern, string> = {
  straight: 'Straight',
  curved: 'Curved',
  zigzag: 'Zigzag',
  irregular: 'Irregular',
  random: 'Random',
};
