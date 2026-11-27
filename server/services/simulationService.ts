import crypto from 'node:crypto';
import path from 'node:path';
import type { ShieldDatabase } from '../database/db.ts';
import { IsolationForestDetector } from '../ml/anomalyDetector.ts';
import { runMultiObjectKalmanTracking } from '../ml/kalmanTracker.ts';
import { MotionPatternClassifier } from '../ml/motionClassifier.ts';
import { extractMotionFeatures, featuresToVector } from '../ml/motionFeatures.ts';
import {
  buildPresetConfig,
  generateObjectTrajectory,
} from '../ml/trajectoryGenerator.ts';
import { TrajectoryPredictor } from '../ml/trajectoryPredictor.ts';
import type {
  AnomalyEventResult,
  ModelPerformanceBundle,
  MotionClassificationResult,
  PredictionComparisonResult,
  SimulationConfig,
  SimulationSummary,
  TrajectoryPointRecord,
} from '../types.ts';

export type SimulationFrameBroadcaster = (payload: {
  type: 'simulation:tick' | 'simulation:state' | 'system:ready';
  simulationId?: string;
  currentStep?: number;
  status?: string;
  data?: unknown;
}) => void;

export class SimulationService {
  public readonly db: ShieldDatabase;
  public readonly classifier: MotionPatternClassifier;
  public readonly anomalyDetector: IsolationForestDetector;
  public readonly predictor: TrajectoryPredictor;
  private broadcaster: SimulationFrameBroadcaster | null = null;
  private activeTimer: NodeJS.Timeout | null = null;
  private activeSimId: string | null = null;
  private initializing = false;
  private ready = false;
  private lastAvgLatencyMs = 4.2;

  constructor(db: ShieldDatabase, modelDir = './data/models') {
    this.db = db;
    const resolvedDir = path.resolve(modelDir);
    this.classifier = new MotionPatternClassifier(resolvedDir);
    this.anomalyDetector = new IsolationForestDetector(resolvedDir);
    this.predictor = new TrajectoryPredictor(resolvedDir);
  }

  setBroadcaster(fn: SimulationFrameBroadcaster): void {
    this.broadcaster = fn;
  }

  getSystemStatus(): {
    ready: boolean;
    initializing: boolean;
    models: { classifier: boolean; anomalyDetector: boolean; predictor: boolean };
    activeSimulationId: string | null;
    avgLatencyMs: number;
  } {
    return {
      ready: this.ready,
      initializing: this.initializing,
      models: {
        classifier: this.classifier.isTrained(),
        anomalyDetector: this.anomalyDetector.isTrained(),
        predictor: this.predictor.isTrained(),
      },
      activeSimulationId: this.activeSimId,
      avgLatencyMs: Number(this.lastAvgLatencyMs.toFixed(2)),
    };
  }

  getModelPerformance(): ModelPerformanceBundle {
    return {
      classifier: this.classifier.getMetrics(),
      anomalyDetector: this.anomalyDetector.getMetrics(),
      predictor: this.predictor.getMetrics(),
    };
  }

  async initializeOnStartup(): Promise<void> {
    if (this.initializing) return;
    this.initializing = true;
    try {
      const clsLoaded = this.classifier.loadIfExists();
      const anomLoaded = this.anomalyDetector.loadIfExists();
      const predLoaded = this.predictor.loadIfExists();

      if (!clsLoaded) {
        this.classifier.trainAndEvaluate();
      }
      if (!anomLoaded) {
        this.anomalyDetector.trainAndEvaluate();
      }
      if (!predLoaded) {
        this.predictor.trainAndEvaluate();
      }

      this.db.saveModelMetrics(this.getModelPerformance());

      const existing = this.db.listSimulations();
      if (existing.length === 0) {
        this.seedDefaultSimulations();
      }
      this.ready = true;
      this.broadcaster?.({ type: 'system:ready', data: this.getSystemStatus() });
    } finally {
      this.initializing = false;
    }
  }

  retrainAllModels(): ModelPerformanceBundle {
    this.classifier.trainAndEvaluate();
    this.anomalyDetector.trainAndEvaluate();
    this.predictor.trainAndEvaluate();
    const bundle = this.getModelPerformance();
    this.db.saveModelMetrics(bundle);
    return bundle;
  }

  resetDemoData(): SimulationSummary[] {
    this.stopTimer();
    this.db.clearAllSimulationData();
    return this.seedDefaultSimulations();
  }

  private seedDefaultSimulations(): SimulationSummary[] {
    const presets = ['mixed_surveillance', 'zigzag_analysis', 'multi_object_tracking'];
    const created: SimulationSummary[] = [];
    for (let i = 0; i < presets.length; i++) {
      const cfg = buildPresetConfig(presets[i]);
      const sim = this.createAndAnalyzeSimulation(cfg, i === 0 ? 48 : cfg.durationSec * cfg.samplingHz);
      created.push(sim);
    }
    return created;
  }

  createAndAnalyzeSimulation(config: SimulationConfig, initialStepOverride?: number): SimulationSummary {
    const t0 = performance.now();
    const simId = `sim_${crypto.randomUUID().slice(0, 8)}`;
    const dtSteps = Math.max(12, Math.floor(config.durationSec * config.samplingHz) + 1);
    const initialStep = initialStepOverride !== undefined ? Math.min(dtSteps - 1, initialStepOverride) : dtSteps - 1;

    const sim = this.db.createSimulationRecord(
      simId,
      config,
      dtSteps,
      initialStep >= dtSteps - 1 ? 'completed' : 'paused',
      initialStep,
    );

    const pointsByObject = new Map<string, TrajectoryPointRecord[]>();
    const objectIds: string[] = [];

    config.objects.forEach((objCfg, idx) => {
      const objId = `${simId}_obj_${idx + 1}`;
      objectIds.push(objId);
      this.db.insertSimulatedObject(objId, simId, objCfg);

      const pts = generateObjectTrajectory(
        simId,
        objId,
        {
          ...objCfg,
          measurementNoiseKm: objCfg.measurementNoiseKm || config.measurementNoiseKm,
        },
        config.durationSec,
        config.samplingHz,
        config.seed + idx * 131 + 17,
      );
      pointsByObject.set(objId, pts);
      this.db.insertTrajectoryPoints(pts);
    });

    // Run 2D Kalman Filter + GNN data association across all objects
    const trackingByObject = runMultiObjectKalmanTracking(
      simId,
      pointsByObject,
      config.measurementNoiseKm,
    );
    for (const states of trackingByObject.values()) {
      this.db.insertTrackingStates(states);
    }

    // Run Motion Classification, Anomaly Detection, and Dual Forecasting for each object
    for (const objId of objectIds) {
      const pts = pointsByObject.get(objId) ?? [];
      const trk = trackingByObject.get(objId) ?? [];
      const evalSlice = Math.min(pts.length, Math.max(12, initialStep + 1));
      this.analyzeObjectUpToStep(simId, objId, pts, trk, evalSlice - 1, config.measurementNoiseKm);
    }

    const elapsed = performance.now() - t0;
    this.lastAvgLatencyMs = Math.max(0.8, elapsed / Math.max(1, objectIds.length));
    return this.db.getSimulationById(simId) ?? sim;
  }

  analyzeObjectUpToStep(
    simulationId: string,
    objectId: string,
    allPoints: TrajectoryPointRecord[],
    allTracking: Array<{ estX: number; estY: number; timestampSec: number }>,
    stepIdx: number,
    measurementNoiseKm = 0.45,
  ): void {
    const slicedPts = allPoints.slice(0, stepIdx + 1);
    const slicedTrk = allTracking.slice(0, stepIdx + 1);
    if (slicedPts.length < 6) return;

    const seq = slicedTrk.length === slicedPts.length
      ? slicedTrk.map((s) => ({ x: s.estX, y: s.estY, t: s.timestampSec }))
      : slicedPts.map((p) => ({ x: p.observedX, y: p.observedY, t: p.timestampSec }));

    const tStart = performance.now();
    const features = extractMotionFeatures(seq);
    const clsPred = this.classifier.predictVector(featuresToVector(features));
    const clsLatency = Math.max(0.15, performance.now() - tStart);

    const clsRecord: MotionClassificationResult = {
      simulationId,
      objectId,
      predictedClass: clsPred.predictedClass,
      confidence: clsPred.confidence,
      classProbabilities: clsPred.classProbabilities,
      features,
      latencyMs: Number(clsLatency.toFixed(2)),
      createdAt: new Date().toISOString(),
    };
    this.db.upsertMotionClassification(clsRecord);

    // Sliding window anomaly scan across trajectory milestones
    const windowSize = Math.min(18, Math.max(10, Math.floor(slicedPts.length * 0.45)));
    const stride = Math.max(4, Math.floor(slicedPts.length / 4));
    let recordedAny = false;
    for (let end = windowSize; end <= seq.length; end += stride) {
      const subSeq = seq.slice(Math.max(0, end - windowSize), end);
      const subFeat = extractMotionFeatures(subSeq);
      const anom = this.anomalyDetector.scoreFeatures(subFeat);
      if (anom.isAnomalous || end + stride > seq.length) {
        const pt = slicedPts[end - 1];
        const ev: AnomalyEventResult = {
          simulationId,
          objectId,
          stepIndex: pt.stepIndex,
          timestampSec: pt.timestampSec,
          anomalyScore: anom.anomalyScore,
          isAnomalous: anom.isAnomalous,
          severity: anom.severity,
          summary: anom.summary,
          contributingFeatures: anom.contributingFeatures,
          createdAt: new Date().toISOString(),
        };
        this.db.insertAnomalyEvent(ev);
        recordedAny = true;
      }
    }
    if (!recordedAny) {
      const anom = this.anomalyDetector.scoreFeatures(features);
      const pt = slicedPts[slicedPts.length - 1];
      this.db.insertAnomalyEvent({
        simulationId,
        objectId,
        stepIndex: pt.stepIndex,
        timestampSec: pt.timestampSec,
        anomalyScore: anom.anomalyScore,
        isAnomalous: anom.isAnomalous,
        severity: anom.severity,
        summary: anom.summary,
        contributingFeatures: anom.contributingFeatures,
        createdAt: new Date().toISOString(),
      });
    }

    // Dual Trajectory Forecasting (at evaluation anchor so we can also measure ground-truth future error if points exist)
    const forecastAnchorIdx =
      allPoints.length - 1 - stepIdx >= 6
        ? stepIdx
        : Math.max(8, allPoints.length - 11);

    const historyForPred = allPoints
      .slice(0, forecastAnchorIdx + 1)
      .map((p) => ({ x: p.observedX, y: p.observedY, t: p.timestampSec }));

    const horizonSteps = 10;
    const kalmanForecast = this.predictor.forecastWithKalman(historyForPred, horizonSteps, measurementNoiseKm);
    const mlForecast = this.predictor.forecastWithML(historyForPred, horizonSteps);
    const actualFuture = allPoints
      .slice(forecastAnchorIdx + 1, forecastAnchorIdx + 1 + horizonSteps)
      .map((p, idx) => ({
        stepOffset: idx + 1,
        timestampSec: p.timestampSec,
        x: p.trueX,
        y: p.trueY,
      }));

    const computeErrors = (forecast: typeof kalmanForecast) => {
      const n = Math.min(forecast.length, actualFuture.length);
      if (n === 0) return { mae: null, rmse: null };
      let sum = 0;
      let sumSq = 0;
      for (let i = 0; i < n; i++) {
        const d = Math.hypot(forecast[i].x - actualFuture[i].x, forecast[i].y - actualFuture[i].y);
        sum += d;
        sumSq += d * d;
      }
      return {
        mae: Number((sum / n).toFixed(4)),
        rmse: Number(Math.sqrt(sumSq / n).toFixed(4)),
      };
    };

    const kErr = computeErrors(kalmanForecast);
    const mErr = computeErrors(mlForecast);

    const predRecord: PredictionComparisonResult = {
      simulationId,
      objectId,
      baseStepIndex: forecastAnchorIdx,
      horizonSteps,
      kalmanForecast,
      mlForecast,
      actualFuture,
      kalmanMaeKm: kErr.mae,
      kalmanRmseKm: kErr.rmse,
      mlMaeKm: mErr.mae,
      mlRmseKm: mErr.rmse,
      createdAt: new Date().toISOString(),
    };
    this.db.insertPredictionResult(predRecord);
  }

  startSimulationPlayback(simulationId: string, speedMultiplier?: number): SimulationSummary | null {
    const sim = this.db.getSimulationById(simulationId);
    if (!sim) return null;

    this.stopTimer();
    const speed = speedMultiplier ?? sim.playbackSpeed ?? 1;
    let nextStep = sim.currentStep;
    if (nextStep >= sim.totalSteps - 1) {
      nextStep = 0;
    }

    this.db.updateSimulationPlayback(simulationId, {
      status: 'running',
      currentStep: nextStep,
      playbackSpeed: speed,
    });
    this.activeSimId = simulationId;

    const intervalMs = Math.max(120, Math.round(1000 / (Math.max(0.5, sim.samplingHz) * Math.max(0.25, speed))));
    this.activeTimer = setInterval(() => {
      const current = this.db.getSimulationById(simulationId);
      if (!current || current.status !== 'running') {
        this.stopTimer();
        return;
      }
      const advanced = current.currentStep + 1;
      if (advanced >= current.totalSteps - 1) {
        this.db.updateSimulationPlayback(simulationId, {
          status: 'completed',
          currentStep: current.totalSteps - 1,
        });
        this.reanalyzeSimulationAtStep(simulationId, current.totalSteps - 1);
        this.stopTimer();
        this.broadcaster?.({
          type: 'simulation:tick',
          simulationId,
          currentStep: current.totalSteps - 1,
          status: 'completed',
        });
        return;
      }

      this.db.updateSimulationPlayback(simulationId, { currentStep: advanced });
      // Periodically refresh ML classification/anomalies during live playback
      if (advanced % 5 === 0 || advanced === current.totalSteps - 1) {
        this.reanalyzeSimulationAtStep(simulationId, advanced);
      }
      this.broadcaster?.({
        type: 'simulation:tick',
        simulationId,
        currentStep: advanced,
        status: 'running',
      });
    }, intervalMs);

    return this.db.getSimulationById(simulationId);
  }

  pauseSimulationPlayback(simulationId: string): SimulationSummary | null {
    if (this.activeSimId === simulationId) {
      this.stopTimer();
    }
    this.db.updateSimulationPlayback(simulationId, { status: 'paused' });
    const updated = this.db.getSimulationById(simulationId);
    if (updated) {
      this.broadcaster?.({
        type: 'simulation:state',
        simulationId,
        currentStep: updated.currentStep,
        status: updated.status,
      });
    }
    return updated;
  }

  resetSimulationPlayback(simulationId: string): SimulationSummary | null {
    if (this.activeSimId === simulationId) {
      this.stopTimer();
    }
    this.db.updateSimulationPlayback(simulationId, { status: 'idle', currentStep: 0 });
    const updated = this.db.getSimulationById(simulationId);
    if (updated) {
      this.broadcaster?.({
        type: 'simulation:state',
        simulationId,
        currentStep: 0,
        status: 'idle',
      });
    }
    return updated;
  }

  seekSimulationStep(simulationId: string, step: number): SimulationSummary | null {
    const sim = this.db.getSimulationById(simulationId);
    if (!sim) return null;
    const clamped = Math.max(0, Math.min(sim.totalSteps - 1, Math.round(step)));
    this.db.updateSimulationPlayback(simulationId, { currentStep: clamped });
    this.reanalyzeSimulationAtStep(simulationId, clamped);
    const updated = this.db.getSimulationById(simulationId);
    this.broadcaster?.({
      type: 'simulation:tick',
      simulationId,
      currentStep: clamped,
      status: updated?.status ?? sim.status,
    });
    return updated;
  }

  private reanalyzeSimulationAtStep(simulationId: string, stepIdx: number): void {
    const sim = this.db.getSimulationById(simulationId);
    if (!sim) return;
    const objects = this.db.listObjectsForSimulation(simulationId);
    const t0 = performance.now();
    this.db.clearSimulationAnomalies(simulationId);

    for (const obj of objects) {
      const pts = this.db.getTrajectoryPoints(simulationId, obj.id);
      const trk = this.db.getTrackingStates(simulationId, obj.id);
      this.analyzeObjectUpToStep(
        simulationId,
        obj.id,
        pts,
        trk,
        Math.max(5, Math.min(pts.length - 1, stepIdx)),
        sim.measurementNoiseKm,
      );
    }
    const elapsed = performance.now() - t0;
    this.lastAvgLatencyMs = Math.max(0.6, elapsed / Math.max(1, objects.length));
  }

  computePrediction(
    objectId: string,
    baseStepIndex?: number,
    horizonSteps = 10,
  ): PredictionComparisonResult | null {
    const obj = this.db.getObjectById(objectId);
    if (!obj) return null;
    const sim = this.db.getSimulationById(obj.simulationId);
    const allPts = this.db.getTrajectoryPoints(obj.simulationId, objectId);
    if (allPts.length < 8) return null;

    const anchor =
      baseStepIndex !== undefined
        ? Math.max(6, Math.min(allPts.length - 1, baseStepIndex))
        : Math.max(6, Math.min(allPts.length - 1, sim?.currentStep ?? allPts.length - 1));

    const history = allPts.slice(0, anchor + 1).map((p) => ({
      x: p.observedX,
      y: p.observedY,
      t: p.timestampSec,
    }));

    const kalmanForecast = this.predictor.forecastWithKalman(
      history,
      horizonSteps,
      sim?.measurementNoiseKm ?? 0.45,
    );
    const mlForecast = this.predictor.forecastWithML(history, horizonSteps);
    const actualFuture = allPts
      .slice(anchor + 1, anchor + 1 + horizonSteps)
      .map((p, idx) => ({
        stepOffset: idx + 1,
        timestampSec: p.timestampSec,
        x: p.trueX,
        y: p.trueY,
      }));

    const calcErr = (fc: typeof kalmanForecast) => {
      const n = Math.min(fc.length, actualFuture.length);
      if (n === 0) return { mae: null, rmse: null };
      let sum = 0;
      let sq = 0;
      for (let i = 0; i < n; i++) {
        const d = Math.hypot(fc[i].x - actualFuture[i].x, fc[i].y - actualFuture[i].y);
        sum += d;
        sq += d * d;
      }
      return {
        mae: Number((sum / n).toFixed(4)),
        rmse: Number(Math.sqrt(sq / n).toFixed(4)),
      };
    };

    const kErr = calcErr(kalmanForecast);
    const mErr = calcErr(mlForecast);

    const res: PredictionComparisonResult = {
      simulationId: obj.simulationId,
      objectId,
      baseStepIndex: anchor,
      horizonSteps,
      kalmanForecast,
      mlForecast,
      actualFuture,
      kalmanMaeKm: kErr.mae,
      kalmanRmseKm: kErr.rmse,
      mlMaeKm: mErr.mae,
      mlRmseKm: mErr.rmse,
      createdAt: new Date().toISOString(),
    };
    this.db.insertPredictionResult(res);
    return res;
  }

  private stopTimer(): void {
    if (this.activeTimer) {
      clearInterval(this.activeTimer);
      this.activeTimer = null;
    }
    this.activeSimId = null;
  }
}
