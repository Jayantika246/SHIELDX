import fs from 'node:fs';
import path from 'node:path';
import type { ForecastPoint, MovementPattern, PredictorMetrics } from '../types.ts';
import { KalmanFilter2D } from './kalmanTracker.ts';
import { SeededRandom } from './prng.ts';
import { generateObjectTrajectory } from './trajectoryGenerator.ts';

const HORIZON_STEPS = 10;

interface RegTreeNode {
  leaf: boolean;
  value?: number;
  featureIdx?: number;
  threshold?: number;
  left?: RegTreeNode;
  right?: RegTreeNode;
}

interface HorizonEnsemble {
  treesX: RegTreeNode[];
  treesY: RegTreeNode[];
  residualStdKm: number;
}

interface SerializedPredictorModel {
  trainedAt: string;
  horizonSteps: number;
  ensembles: HorizonEnsemble[];
  metrics: PredictorMetrics;
}

function buildRegressionTree(
  X: number[][],
  target: number[],
  indices: number[],
  depth: number,
  maxDepth: number,
  minSamplesSplit: number,
  rng: SeededRandom,
): RegTreeNode {
  const n = indices.length;
  let sum = 0;
  for (const idx of indices) sum += target[idx];
  const meanVal = n > 0 ? sum / n : 0;

  if (depth >= maxDepth || n < minSamplesSplit) {
    return { leaf: true, value: meanVal };
  }

  let totalSqErr = 0;
  for (const idx of indices) {
    const d = target[idx] - meanVal;
    totalSqErr += d * d;
  }

  const numFeatures = X[0].length;
  const mtry = Math.max(3, Math.floor(numFeatures * 0.7));
  const pool = Array.from({ length: numFeatures }, (_, i) => i);
  const featCandidates: number[] = [];
  for (let i = 0; i < mtry && pool.length > 0; i++) {
    featCandidates.push(pool.splice(Math.floor(rng.next() * pool.length), 1)[0]);
  }

  let bestReduction = 1e-7;
  let bestFeature = -1;
  let bestThreshold = 0;
  let bestLeft: number[] = [];
  let bestRight: number[] = [];

  for (const featIdx of featCandidates) {
    const pairs = indices.map((idx) => ({ val: X[idx][featIdx], y: target[idx], idx }));
    pairs.sort((a, b) => a.val - b.val);

    let leftSum = 0;
    let leftSqSum = 0;
    let rightSum = sum;
    let rightSqSum = 0;
    for (const p of pairs) rightSqSum += p.y * p.y;

    const stride = Math.max(1, Math.floor(pairs.length / 18));
    for (let i = 0; i < pairs.length - 1; i++) {
      const yVal = pairs[i].y;
      leftSum += yVal;
      leftSqSum += yVal * yVal;
      rightSum -= yVal;
      rightSqSum -= yVal * yVal;

      if (pairs[i].val === pairs[i + 1].val) continue;
      if (i % stride !== 0) continue;

      const nL = i + 1;
      const nR = n - nL;
      if (nL < 3 || nR < 3) continue;

      const sseL = Math.max(0, leftSqSum - (leftSum * leftSum) / nL);
      const sseR = Math.max(0, rightSqSum - (rightSum * rightSum) / nR);
      const reduction = totalSqErr - (sseL + sseR);

      if (reduction > bestReduction) {
        bestReduction = reduction;
        bestFeature = featIdx;
        bestThreshold = 0.5 * (pairs[i].val + pairs[i + 1].val);
        bestLeft = pairs.slice(0, i + 1).map((p) => p.idx);
        bestRight = pairs.slice(i + 1).map((p) => p.idx);
      }
    }
  }

  if (bestFeature === -1 || bestLeft.length === 0 || bestRight.length === 0) {
    return { leaf: true, value: meanVal };
  }

  return {
    leaf: false,
    featureIdx: bestFeature,
    threshold: bestThreshold,
    left: buildRegressionTree(X, target, bestLeft, depth + 1, maxDepth, minSamplesSplit, rng),
    right: buildRegressionTree(X, target, bestRight, depth + 1, maxDepth, minSamplesSplit, rng),
  };
}

function predictRegTree(node: RegTreeNode, x: number[]): number {
  let curr = node;
  while (!curr.leaf && curr.featureIdx !== undefined && curr.threshold !== undefined) {
    curr = x[curr.featureIdx] <= curr.threshold ? curr.left! : curr.right!;
  }
  return curr.value ?? 0;
}

/**
 * Extracts a rotation/kinematic feature vector from a trailing window of at least 6 points
 * so the ML sequence regressor learns velocity, acceleration, turn-rate, and oscillation dynamics.
 */
export function buildWindowFeatures(windowPts: Array<{ x: number; y: number; t: number }>): number[] {
  const n = windowPts.length;
  const p0 = windowPts[n - 1];
  const p1 = windowPts[Math.max(0, n - 2)];
  const p2 = windowPts[Math.max(0, n - 3)];
  const p3 = windowPts[Math.max(0, n - 4)];
  const p4 = windowPts[Math.max(0, n - 5)];
  const p5 = windowPts[Math.max(0, n - 6)];

  const dt1 = Math.max(0.05, p0.t - p1.t);
  const dt2 = Math.max(0.05, p1.t - p2.t);
  const dt3 = Math.max(0.05, p2.t - p3.t);
  const dt4 = Math.max(0.05, p3.t - p4.t);
  const dt5 = Math.max(0.05, p4.t - p5.t);

  const vx1 = (p0.x - p1.x) / dt1;
  const vy1 = (p0.y - p1.y) / dt1;
  const vx2 = (p1.x - p2.x) / dt2;
  const vy2 = (p1.y - p2.y) / dt2;
  const vx3 = (p2.x - p3.x) / dt3;
  const vy3 = (p2.y - p3.y) / dt3;
  const vx4 = (p3.x - p4.x) / dt4;
  const vy4 = (p4.y - p5.y) / dt5;

  const ax1 = (vx1 - vx2) / dt1;
  const ay1 = (vy1 - vy2) / dt1;
  const ax2 = (vx2 - vx3) / dt2;
  const ay2 = (vy2 - vy3) / dt2;

  const h1 = Math.atan2(vy1, vx1);
  const h2 = Math.atan2(vy2, vx2);
  const h3 = Math.atan2(vy3, vx3);
  const wrap = (a: number) => {
    let v = a;
    while (v > Math.PI) v -= 2 * Math.PI;
    while (v < -Math.PI) v += 2 * Math.PI;
    return v;
  };
  const dH1 = wrap(h1 - h2) / dt1;
  const dH2 = wrap(h2 - h3) / dt2;
  const speed = Math.hypot(vx1, vy1);

  return [
    vx1,
    vy1,
    vx2,
    vy2,
    vx3,
    vy3,
    vx4,
    vy4,
    ax1,
    ay1,
    ax2,
    ay2,
    speed,
    dH1,
    dH2,
    dH1 - dH2,
  ];
}

interface SequenceSample {
  features: number[];
  deltaXByH: number[];
  deltaYByH: number[];
  windowPts: Array<{ x: number; y: number; t: number }>;
  futurePts: Array<{ x: number; y: number; t: number }>;
}

function generateSequenceWindows(numTrajectories: number, seed: number): SequenceSample[] {
  const rng = new SeededRandom(seed);
  const patterns: MovementPattern[] = ['straight', 'curved', 'zigzag', 'irregular', 'random'];
  const samples: SequenceSample[] = [];

  for (let i = 0; i < numTrajectories; i++) {
    const pattern = patterns[i % patterns.length];
    const pts = generateObjectTrajectory(
      'seq',
      `seq-${i}`,
      {
        label: `seq-${i}`,
        pattern,
        initialX: rng.range(-50, 50),
        initialY: rng.range(-50, 50),
        initialAltitudeKm: 7,
        speedKmPerSec: rng.range(1.0, 1.85),
        headingDeg: rng.range(0, 360),
        zigzagFrequencyHz: rng.range(0.06, 0.13),
        lateralDisplacementKm: rng.range(5, 11),
        turnRateDegPerSec: (rng.next() > 0.5 ? 1 : -1) * rng.range(1.5, 3.8),
        measurementNoiseKm: rng.range(0.25, 0.5),
      },
      38,
      1,
      seed + i * 53 + 11,
    );

    // Sample 3 windows per trajectory
    for (const anchor of [12, 18, 24]) {
      if (anchor + HORIZON_STEPS >= pts.length) continue;
      const windowPts = pts.slice(anchor - 7, anchor + 1).map((p) => ({
        x: p.observedX,
        y: p.observedY,
        t: p.timestampSec,
      }));
      const basePt = windowPts[windowPts.length - 1];
      const futurePts = pts.slice(anchor + 1, anchor + 1 + HORIZON_STEPS).map((p) => ({
        x: p.trueX,
        y: p.trueY,
        t: p.timestampSec,
      }));
      const deltaXByH = futurePts.map((fp) => fp.x - basePt.x);
      const deltaYByH = futurePts.map((fp) => fp.y - basePt.y);

      samples.push({
        features: buildWindowFeatures(windowPts),
        deltaXByH,
        deltaYByH,
        windowPts,
        futurePts,
      });
    }
  }
  return samples;
}

export class TrajectoryPredictor {
  private ensembles: HorizonEnsemble[] = [];
  private metrics: PredictorMetrics | null = null;
  private modelPath: string;

  constructor(modelDir: string) {
    this.modelPath = path.join(modelDir, 'trajectory_predictor.json');
  }

  isTrained(): boolean {
    return this.ensembles.length === HORIZON_STEPS && this.metrics !== null && this.metrics.trained;
  }

  getMetrics(): PredictorMetrics {
    if (!this.metrics) {
      return {
        modelName: 'Kalman + RandomForest Sequence Regressor',
        trained: false,
        trainedAt: '',
        trainWindows: 0,
        testWindows: 0,
        horizonSteps: HORIZON_STEPS,
        kalmanOverallMaeKm: 0,
        kalmanOverallRmseKm: 0,
        mlOverallMaeKm: 0,
        mlOverallRmseKm: 0,
        horizonErrors: [],
      };
    }
    return this.metrics;
  }

  loadIfExists(): boolean {
    try {
      if (!fs.existsSync(this.modelPath)) return false;
      const raw = fs.readFileSync(this.modelPath, 'utf-8');
      const parsed = JSON.parse(raw) as SerializedPredictorModel;
      if (!parsed.ensembles?.length || !parsed.metrics?.trained) return false;
      this.ensembles = parsed.ensembles;
      this.metrics = parsed.metrics;
      return true;
    } catch {
      return false;
    }
  }

  trainAndEvaluate(): PredictorMetrics {
    // Disjoint train and held-out test trajectory pools
    const trainSamples = generateSequenceWindows(320, 120007); // ~960 windows
    const testSamples = generateSequenceWindows(100, 520019); // ~300 windows

    const X = trainSamples.map((s) => s.features);
    const rng = new SeededRandom(44991);
    const treesPerHorizon = 12;

    this.ensembles = [];
    for (let h = 0; h < HORIZON_STEPS; h++) {
      const yDx = trainSamples.map((s) => s.deltaXByH[h]);
      const yDy = trainSamples.map((s) => s.deltaYByH[h]);
      const treesX: RegTreeNode[] = [];
      const treesY: RegTreeNode[] = [];

      for (let t = 0; t < treesPerHorizon; t++) {
        const bootIdx = Array.from({ length: X.length }, () => Math.floor(rng.next() * X.length));
        treesX.push(buildRegressionTree(X, yDx, bootIdx, 0, 7, 6, rng));
        treesY.push(buildRegressionTree(X, yDy, bootIdx, 0, 7, 6, rng));
      }

      // Compute test residuals at horizon h for uncertainty calibration & evaluation
      this.ensembles.push({ treesX, treesY, residualStdKm: 1.0 });
    }

    // Evaluate both Kalman forecasting & ML sequence forecasting on held-out test windows
    const kalmanErrs: number[][] = Array.from({ length: HORIZON_STEPS }, () => []);
    const mlErrs: number[][] = Array.from({ length: HORIZON_STEPS }, () => []);

    for (const sample of testSamples) {
      const kfForecast = this.forecastWithKalman(sample.windowPts, HORIZON_STEPS, 0.45);
      const mlForecast = this.forecastWithML(sample.windowPts, HORIZON_STEPS);

      for (let h = 0; h < HORIZON_STEPS; h++) {
        const truth = sample.futurePts[h];
        const kDist = Math.hypot(kfForecast[h].x - truth.x, kfForecast[h].y - truth.y);
        const mDist = Math.hypot(mlForecast[h].x - truth.x, mlForecast[h].y - truth.y);
        kalmanErrs[h].push(kDist);
        mlErrs[h].push(mDist);
      }
    }

    const horizonErrors = [];
    let allKalmanErrs: number[] = [];
    let allMlErrs: number[] = [];

    for (let h = 0; h < HORIZON_STEPS; h++) {
      const kList = kalmanErrs[h];
      const mList = mlErrs[h];
      allKalmanErrs = allKalmanErrs.concat(kList);
      allMlErrs = allMlErrs.concat(mList);

      const kMae = kList.reduce((a, b) => a + b, 0) / kList.length;
      const mMae = mList.reduce((a, b) => a + b, 0) / mList.length;
      const kRmse = Math.sqrt(kList.reduce((a, b) => a + b * b, 0) / kList.length);
      const mRmse = Math.sqrt(mList.reduce((a, b) => a + b * b, 0) / mList.length);

      // Calibrate empirical 1-sigma uncertainty radius per horizon step
      this.ensembles[h].residualStdKm = Number(mRmse.toFixed(4));

      horizonErrors.push({
        step: h + 1,
        kalmanMaeKm: Number(kMae.toFixed(4)),
        mlMaeKm: Number(mMae.toFixed(4)),
        kalmanRmseKm: Number(kRmse.toFixed(4)),
        mlRmseKm: Number(mRmse.toFixed(4)),
      });
    }

    const overallMae = (arr: number[]) => arr.reduce((a, b) => a + b, 0) / arr.length;
    const overallRmse = (arr: number[]) => Math.sqrt(arr.reduce((a, b) => a + b * b, 0) / arr.length);

    const trainedAt = new Date().toISOString();
    this.metrics = {
      modelName: 'Kalman State-Space + RandomForest Sequence Regressor',
      trained: true,
      trainedAt,
      trainWindows: trainSamples.length,
      testWindows: testSamples.length,
      horizonSteps: HORIZON_STEPS,
      kalmanOverallMaeKm: Number(overallMae(allKalmanErrs).toFixed(4)),
      kalmanOverallRmseKm: Number(overallRmse(allKalmanErrs).toFixed(4)),
      mlOverallMaeKm: Number(overallMae(allMlErrs).toFixed(4)),
      mlOverallRmseKm: Number(overallRmse(allMlErrs).toFixed(4)),
      horizonErrors,
    };

    fs.mkdirSync(path.dirname(this.modelPath), { recursive: true });
    const serialized: SerializedPredictorModel = {
      trainedAt,
      horizonSteps: HORIZON_STEPS,
      ensembles: this.ensembles,
      metrics: this.metrics,
    };
    fs.writeFileSync(this.modelPath, JSON.stringify(serialized), 'utf-8');
    return this.metrics;
  }

  forecastWithKalman(
    historyPts: Array<{ x: number; y: number; t: number }>,
    horizonSteps = HORIZON_STEPS,
    measurementNoiseKm = 0.45,
  ): ForecastPoint[] {
    if (historyPts.length < 2) return [];
    const p0 = historyPts[0];
    const p1 = historyPts[1];
    const dt0 = Math.max(0.05, p1.t - p0.t);
    const kf = new KalmanFilter2D(
      p0.x,
      p0.y,
      (p1.x - p0.x) / dt0,
      (p1.y - p0.y) / dt0,
      0.55,
      measurementNoiseKm,
    );
    for (let i = 1; i < historyPts.length; i++) {
      const dt = Math.max(0.05, historyPts[i].t - historyPts[i - 1].t);
      kf.predict(dt);
      kf.update(historyPts[i].x, historyPts[i].y);
    }
    const last = historyPts[historyPts.length - 1];
    const prev = historyPts[historyPts.length - 2];
    const dt = Math.max(0.05, last.t - prev.t);
    return kf.forecastHorizon(horizonSteps, dt, last.t);
  }

  forecastWithML(
    historyPts: Array<{ x: number; y: number; t: number }>,
    horizonSteps = HORIZON_STEPS,
  ): ForecastPoint[] {
    if (this.ensembles.length !== HORIZON_STEPS || historyPts.length < 6) {
      return this.forecastWithKalman(historyPts, horizonSteps);
    }
    const featVec = buildWindowFeatures(historyPts.slice(-8));
    const last = historyPts[historyPts.length - 1];
    const prev = historyPts[historyPts.length - 2];
    const dt = Math.max(0.05, last.t - prev.t);
    const steps = Math.min(horizonSteps, this.ensembles.length);
    const out: ForecastPoint[] = [];

    for (let h = 0; h < steps; h++) {
      const ens = this.ensembles[h];
      const predDx = ens.treesX.reduce((s, tr) => s + predictRegTree(tr, featVec), 0) / ens.treesX.length;
      const predDy = ens.treesY.reduce((s, tr) => s + predictRegTree(tr, featVec), 0) / ens.treesY.length;
      out.push({
        stepOffset: h + 1,
        timestampSec: Number((last.t + (h + 1) * dt).toFixed(3)),
        x: Number((last.x + predDx).toFixed(4)),
        y: Number((last.y + predDy).toFixed(4)),
        uncertaintyRadiusKm: Number((1.96 * ens.residualStdKm).toFixed(4)),
      });
    }
    return out;
  }
}
