export type MovementPattern = 'straight' | 'curved' | 'zigzag' | 'irregular' | 'random';
export type SimulationStatus = 'idle' | 'running' | 'paused' | 'completed';

export type NavSection =
  | 'overview'
  | 'radar'
  | 'trajectory'
  | 'motion'
  | 'prediction'
  | 'anomaly'
  | 'studio'
  | 'reports'
  | 'models'
  | 'settings';

export interface ObjectTrajectoryConfig {
  label: string;
  pattern: MovementPattern;
  initialX: number;
  initialY: number;
  initialAltitudeKm: number;
  speedKmPerSec: number;
  headingDeg: number;
  zigzagFrequencyHz: number;
  lateralDisplacementKm: number;
  turnRateDegPerSec: number;
  measurementNoiseKm: number;
}

export interface SimulationConfig {
  name: string;
  description: string;
  presetKey?: string;
  durationSec: number;
  samplingHz: number;
  measurementNoiseKm: number;
  seed: number;
  objects: ObjectTrajectoryConfig[];
  startAtStepZero?: boolean;
}

export interface SimulationSummary {
  id: string;
  name: string;
  description: string;
  presetKey: string | null;
  status: SimulationStatus;
  durationSec: number;
  samplingHz: number;
  measurementNoiseKm: number;
  seed: number;
  totalSteps: number;
  currentStep: number;
  playbackSpeed: number;
  objectCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface TrajectoryPointRecord {
  id?: number;
  simulationId: string;
  objectId: string;
  stepIndex: number;
  timestampSec: number;
  trueX: number;
  trueY: number;
  altitudeKm: number;
  observedX: number;
  observedY: number;
  trueVx: number;
  trueVy: number;
  trueHeadingDeg: number;
  speedKmPerSec: number;
}

export interface TrackingStateRecord {
  id?: number;
  simulationId: string;
  objectId: string;
  stepIndex: number;
  timestampSec: number;
  estX: number;
  estY: number;
  estVx: number;
  estVy: number;
  estHeadingDeg: number;
  estSpeedKmPerSec: number;
  positionUncertaintyKm: number;
  innovationKm: number;
  trackingConfidence: number;
  trackStatus: 'acquired' | 'coasting' | 'tentative';
}

export interface MotionFeatures {
  directionChanges: number;
  headingVariation: number;
  meanCurvature: number;
  maxCurvature: number;
  lateralDisplacement: number;
  sinuosity: number;
  velocityMean: number;
  velocityVariation: number;
  accelerationVariation: number;
  pathIrregularity: number;
  movementConsistency: number;
  zigzagAlternationScore: number;
}

export interface MotionClassificationResult {
  id?: number;
  simulationId: string;
  objectId: string;
  predictedClass: MovementPattern;
  confidence: number;
  classProbabilities: Record<MovementPattern, number>;
  features: MotionFeatures;
  latencyMs: number;
  createdAt: string;
}

export interface FeatureContribution {
  feature: string;
  label: string;
  value: number;
  baselineMean: number;
  zScore: number;
  contributionWeight: number;
}

export interface AnomalyEventResult {
  id?: number;
  simulationId: string;
  objectId: string;
  stepIndex: number;
  timestampSec: number;
  anomalyScore: number;
  isAnomalous: boolean;
  severity: 'normal' | 'warning' | 'critical';
  summary: string;
  contributingFeatures: FeatureContribution[];
  createdAt: string;
}

export interface ForecastPoint {
  stepOffset: number;
  timestampSec: number;
  x: number;
  y: number;
  uncertaintyRadiusKm: number;
}

export interface PredictionComparisonResult {
  id?: number;
  simulationId: string;
  objectId: string;
  baseStepIndex: number;
  horizonSteps: number;
  kalmanForecast: ForecastPoint[];
  mlForecast: ForecastPoint[];
  actualFuture: Array<{ stepOffset: number; timestampSec: number; x: number; y: number }>;
  kalmanMaeKm: number | null;
  kalmanRmseKm: number | null;
  mlMaeKm: number | null;
  mlRmseKm: number | null;
  createdAt: string;
}

export interface SimulatedObjectSummary {
  id: string;
  simulationId: string;
  callsign: string;
  truePattern: MovementPattern;
  initialX: number;
  initialY: number;
  altitudeKm: number;
  config: ObjectTrajectoryConfig;
  latestPoint?: TrajectoryPointRecord;
  latestTracking?: TrackingStateRecord;
  classification?: MotionClassificationResult;
  latestAnomaly?: AnomalyEventResult;
}

export interface ClassifierMetrics {
  modelName: string;
  trained: boolean;
  trainedAt: string;
  trainSamples: number;
  validationSamples: number;
  testSamples: number;
  accuracy: number;
  macroPrecision: number;
  macroRecall: number;
  macroF1: number;
  classes: MovementPattern[];
  perClass: Record<MovementPattern, { precision: number; recall: number; f1: number; support: number }>;
  confusionMatrix: number[][];
}

export interface AnomalyDetectorMetrics {
  modelName: string;
  trained: boolean;
  trainedAt: string;
  trainSamples: number;
  testSamples: number;
  threshold: number;
  precision: number;
  recall: number;
  f1: number;
  falsePositiveRate: number;
  scoreDistribution: Array<{ bucket: string; nominalCount: number; anomalousCount: number }>;
}

export interface PredictorMetrics {
  modelName: string;
  trained: boolean;
  trainedAt: string;
  trainWindows: number;
  testWindows: number;
  horizonSteps: number;
  kalmanOverallMaeKm: number;
  kalmanOverallRmseKm: number;
  mlOverallMaeKm: number;
  mlOverallRmseKm: number;
  horizonErrors: Array<{
    step: number;
    kalmanMaeKm: number;
    mlMaeKm: number;
    kalmanRmseKm: number;
    mlRmseKm: number;
  }>;
}

export interface ModelPerformanceBundle {
  classifier: ClassifierMetrics;
  anomalyDetector: AnomalyDetectorMetrics;
  predictor: PredictorMetrics;
}

export interface AnalyticsOverviewResponse {
  kpis: {
    totalSimulations: number;
    totalSimulatedObjects: number;
    currentlyTrackedObjects: number;
    detectedIrregularOrZigzag: number;
    anomalyEventCount: number;
    avgModelConfidence: number;
    avgProcessingLatencyMs: number;
  };
  activeSimulation: SimulationSummary | null;
  simulations: SimulationSummary[];
  activeObjects: SimulatedObjectSummary[];
  recentEvents: AnomalyEventResult[];
  allAnomalies: AnomalyEventResult[];
  predictions: PredictionComparisonResult[];
  patternDistribution: Record<MovementPattern, number>;
  modelPerformance: ModelPerformanceBundle;
}

export interface TrajectoryPayload {
  simulation: SimulationSummary;
  objects: SimulatedObjectSummary[];
  points: TrajectoryPointRecord[];
  tracking: TrackingStateRecord[];
  predictions: PredictionComparisonResult[];
  anomalies: AnomalyEventResult[];
}

export interface PresetInfo {
  key: string;
  label: string;
  summary: string;
  sampleConfig: SimulationConfig;
}

export interface GeneratedReportRecord {
  id: string;
  simulationId: string;
  simulationName: string;
  title: string;
  format: 'csv' | 'pdf' | 'json';
  summaryJson: string;
  createdAt: string;
}

export interface SystemStatusResponse {
  ready: boolean;
  initializing: boolean;
  models: { classifier: boolean; anomalyDetector: boolean; predictor: boolean };
  activeSimulationId: string | null;
  avgLatencyMs: number;
  geminiConfigured: boolean;
  anomalyThreshold: number;
  dbStats: {
    simulations: number;
    objects: number;
    trajectoryPoints: number;
    anomalies: number;
    reports: number;
  };
}
