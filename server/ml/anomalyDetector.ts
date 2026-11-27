import fs from 'node:fs';
import path from 'node:path';
import type { AnomalyDetectorMetrics, FeatureContribution, MotionFeatures } from '../types.ts';
import {
  extractMotionFeatures,
  featuresToVector,
  MOTION_FEATURE_LABELS,
  MOTION_FEATURE_NAMES,
} from './motionFeatures.ts';
import { SeededRandom } from './prng.ts';
import { generateObjectTrajectory } from './trajectoryGenerator.ts';

interface IsoNode {
  leaf: boolean;
  size?: number;
  splitAttr?: number;
  splitValue?: number;
  left?: IsoNode;
  right?: IsoNode;
}

interface SerializedAnomalyModel {
  trainedAt: string;
  sampleSize: number;
  maxDepth: number;
  threshold: number;
  featureMeans: number[];
  featureStds: number[];
  trees: IsoNode[];
  metrics: AnomalyDetectorMetrics;
}

function harmonicNumber(n: number): number {
  return Math.log(n) + 0.5772156649;
}

/** Expected path length of unsuccessful search in BST of size n */
function cFactor(n: number): number {
  if (n <= 1) return 0;
  if (n === 2) return 1;
  return 2 * harmonicNumber(n - 1) - (2 * (n - 1)) / n;
}

function buildIsoTree(
  X: number[][],
  indices: number[],
  depth: number,
  maxDepth: number,
  rng: SeededRandom,
): IsoNode {
  if (depth >= maxDepth || indices.length <= 1) {
    return { leaf: true, size: indices.length };
  }

  const numFeatures = X[0].length;
  // Pick a non-constant feature
  const candidates = Array.from({ length: numFeatures }, (_, i) => i);
  while (candidates.length > 0) {
    const pickIdx = Math.floor(rng.next() * candidates.length);
    const attr = candidates.splice(pickIdx, 1)[0];
    let minVal = Infinity;
    let maxVal = -Infinity;
    for (const idx of indices) {
      const v = X[idx][attr];
      if (v < minVal) minVal = v;
      if (v > maxVal) maxVal = v;
    }
    if (maxVal - minVal > 1e-9) {
      const splitVal = rng.range(minVal, maxVal);
      const leftIdx: number[] = [];
      const rightIdx: number[] = [];
      for (const idx of indices) {
        if (X[idx][attr] < splitVal) leftIdx.push(idx);
        else rightIdx.push(idx);
      }
      return {
        leaf: false,
        splitAttr: attr,
        splitValue: splitVal,
        left: buildIsoTree(X, leftIdx, depth + 1, maxDepth, rng),
        right: buildIsoTree(X, rightIdx, depth + 1, maxDepth, rng),
      };
    }
  }

  return { leaf: true, size: indices.length };
}

function pathLength(node: IsoNode, x: number[], currentDepth = 0): number {
  if (node.leaf) {
    return currentDepth + cFactor(node.size ?? 1);
  }
  if (x[node.splitAttr!] < node.splitValue!) {
    return pathLength(node.left!, x, currentDepth + 1);
  }
  return pathLength(node.right!, x, currentDepth + 1);
}

function sampleNominalFeatures(count: number, seed: number): number[][] {
  const rng = new SeededRandom(seed);
  const out: number[][] = [];
  for (let i = 0; i < count; i++) {
    const pattern = i % 2 === 0 ? 'straight' : 'curved';
    const pts = generateObjectTrajectory(
      'iso-train',
      `nom-${i}`,
      {
        label: `nom-${i}`,
        pattern,
        initialX: rng.range(-55, 55),
        initialY: rng.range(-55, 55),
        initialAltitudeKm: rng.range(5, 13),
        speedKmPerSec: rng.range(1.1, 1.85),
        headingDeg: rng.range(0, 360),
        zigzagFrequencyHz: 0.05,
        lateralDisplacementKm: 3,
        turnRateDegPerSec: (rng.next() > 0.5 ? 1 : -1) * rng.range(0.8, 3.0),
        measurementNoiseKm: rng.range(0.25, 0.55),
      },
      rng.range(24, 55),
      1,
      seed + i * 29 + 7,
    );
    out.push(
      featuresToVector(
        extractMotionFeatures(pts.map((p) => ({ x: p.observedX, y: p.observedY, t: p.timestampSec }))),
      ),
    );
  }
  return out;
}

function sampleAnomalousFeatures(count: number, seed: number): number[][] {
  const rng = new SeededRandom(seed);
  const out: number[][] = [];
  for (let i = 0; i < count; i++) {
    const pattern = i % 3 === 0 ? 'zigzag' : i % 3 === 1 ? 'irregular' : 'random';
    const pts = generateObjectTrajectory(
      'iso-anom',
      `anom-${i}`,
      {
        label: `anom-${i}`,
        pattern,
        initialX: rng.range(-50, 50),
        initialY: rng.range(-50, 50),
        initialAltitudeKm: rng.range(3, 11),
        speedKmPerSec: rng.range(1.0, 2.1),
        headingDeg: rng.range(0, 360),
        zigzagFrequencyHz: rng.range(0.08, 0.16),
        lateralDisplacementKm: rng.range(6.5, 13.5),
        turnRateDegPerSec: 0,
        measurementNoiseKm: rng.range(0.3, 0.65),
      },
      rng.range(28, 55),
      1,
      seed + i * 41 + 19,
    );
    out.push(
      featuresToVector(
        extractMotionFeatures(pts.map((p) => ({ x: p.observedX, y: p.observedY, t: p.timestampSec }))),
      ),
    );
  }
  return out;
}

export class IsolationForestDetector {
  private trees: IsoNode[] = [];
  private sampleSize = 128;
  private maxDepth = 7;
  private threshold = 0.57;
  private featureMeans: number[] = [];
  private featureStds: number[] = [];
  private metrics: AnomalyDetectorMetrics | null = null;
  private modelPath: string;

  constructor(modelDir: string) {
    this.modelPath = path.join(modelDir, 'anomaly_detector.json');
  }

  isTrained(): boolean {
    return this.trees.length > 0 && this.metrics !== null && this.metrics.trained;
  }

  getThreshold(): number {
    return this.threshold;
  }

  setThreshold(nextThreshold: number): void {
    this.threshold = Math.max(0.45, Math.min(0.85, nextThreshold));
  }

  getMetrics(): AnomalyDetectorMetrics {
    if (!this.metrics) {
      return {
        modelName: 'IsolationForest-AnomalyDetector-v1',
        trained: false,
        trainedAt: '',
        trainSamples: 0,
        testSamples: 0,
        threshold: this.threshold,
        precision: 0,
        recall: 0,
        f1: 0,
        falsePositiveRate: 0,
        scoreDistribution: [],
      };
    }
    return this.metrics;
  }

  loadIfExists(): boolean {
    try {
      if (!fs.existsSync(this.modelPath)) return false;
      const raw = fs.readFileSync(this.modelPath, 'utf-8');
      const parsed = JSON.parse(raw) as SerializedAnomalyModel;
      if (!parsed.trees?.length || !parsed.metrics?.trained) return false;
      this.trees = parsed.trees;
      this.sampleSize = parsed.sampleSize;
      this.maxDepth = parsed.maxDepth;
      this.threshold = parsed.threshold;
      this.featureMeans = parsed.featureMeans;
      this.featureStds = parsed.featureStds;
      this.metrics = parsed.metrics;
      return true;
    } catch {
      return false;
    }
  }

  trainAndEvaluate(): AnomalyDetectorMetrics {
    const trainNominal = sampleNominalFeatures(360, 210001);
    const valNominal = sampleNominalFeatures(100, 410009);
    const testNominal = sampleNominalFeatures(120, 710017);
    const testAnomalous = sampleAnomalousFeatures(80, 910033);

    const numFeatures = MOTION_FEATURE_NAMES.length;
    this.featureMeans = new Array(numFeatures).fill(0);
    this.featureStds = new Array(numFeatures).fill(1);

    for (let j = 0; j < numFeatures; j++) {
      const col = trainNominal.map((r) => r[j]);
      const mean = col.reduce((a, b) => a + b, 0) / col.length;
      const variance = col.reduce((a, b) => a + (b - mean) * (b - mean), 0) / col.length;
      this.featureMeans[j] = mean;
      this.featureStds[j] = Math.max(0.02, Math.sqrt(variance));
    }

    const rng = new SeededRandom(55123);
    const numTrees = 80;
    this.sampleSize = 128;
    this.maxDepth = Math.ceil(Math.log2(this.sampleSize));
    this.trees = [];

    for (let t = 0; t < numTrees; t++) {
      const subsample: number[] = [];
      for (let i = 0; i < this.sampleSize; i++) {
        subsample.push(Math.floor(rng.next() * trainNominal.length));
      }
      this.trees.push(buildIsoTree(trainNominal, subsample, 0, this.maxDepth, rng));
    }

    // Calibrate threshold on validation nominal split at 95th percentile
    const valScores = valNominal.map((v) => this.rawScore(v)).sort((a, b) => a - b);
    const p95 = valScores[Math.min(valScores.length - 1, Math.floor(valScores.length * 0.95))];
    this.threshold = Number(Math.max(0.52, Math.min(0.66, p95)).toFixed(4));

    // Evaluate on held-out test set
    let tp = 0;
    let fp = 0;
    let tn = 0;
    let fn = 0;

    const buckets = [
      { min: 0.2, max: 0.35, label: '0.20-0.35', nominalCount: 0, anomalousCount: 0 },
      { min: 0.35, max: 0.45, label: '0.35-0.45', nominalCount: 0, anomalousCount: 0 },
      { min: 0.45, max: 0.55, label: '0.45-0.55', nominalCount: 0, anomalousCount: 0 },
      { min: 0.55, max: 0.65, label: '0.55-0.65', nominalCount: 0, anomalousCount: 0 },
      { min: 0.65, max: 0.75, label: '0.65-0.75', nominalCount: 0, anomalousCount: 0 },
      { min: 0.75, max: 1.01, label: '0.75-1.00', nominalCount: 0, anomalousCount: 0 },
    ];

    for (const vec of testNominal) {
      const score = this.rawScore(vec);
      if (score >= this.threshold) fp++;
      else tn++;
      const b = buckets.find((bk) => score >= bk.min && score < bk.max) ?? buckets[0];
      b.nominalCount++;
    }

    for (const vec of testAnomalous) {
      const score = this.rawScore(vec);
      if (score >= this.threshold) tp++;
      else fn++;
      const b = buckets.find((bk) => score >= bk.min && score < bk.max) ?? buckets[buckets.length - 1];
      b.anomalousCount++;
    }

    const precision = tp + fp > 0 ? tp / (tp + fp) : 0;
    const recall = tp + fn > 0 ? tp / (tp + fn) : 0;
    const f1 = precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0;
    const fpr = fp + tn > 0 ? fp / (fp + tn) : 0;

    const trainedAt = new Date().toISOString();
    this.metrics = {
      modelName: 'IsolationForest-AnomalyDetector-v1 (80 Trees)',
      trained: true,
      trainedAt,
      trainSamples: trainNominal.length,
      testSamples: testNominal.length + testAnomalous.length,
      threshold: this.threshold,
      precision: Number(precision.toFixed(4)),
      recall: Number(recall.toFixed(4)),
      f1: Number(f1.toFixed(4)),
      falsePositiveRate: Number(fpr.toFixed(4)),
      scoreDistribution: buckets.map((b) => ({
        bucket: b.label,
        nominalCount: b.nominalCount,
        anomalousCount: b.anomalousCount,
      })),
    };

    fs.mkdirSync(path.dirname(this.modelPath), { recursive: true });
    const serialized: SerializedAnomalyModel = {
      trainedAt,
      sampleSize: this.sampleSize,
      maxDepth: this.maxDepth,
      threshold: this.threshold,
      featureMeans: this.featureMeans,
      featureStds: this.featureStds,
      trees: this.trees,
      metrics: this.metrics,
    };
    fs.writeFileSync(this.modelPath, JSON.stringify(serialized), 'utf-8');
    return this.metrics;
  }

  rawScore(vec: number[]): number {
    if (!this.isTrained() && this.trees.length === 0) {
      throw new Error('IsolationForestDetector is not trained.');
    }
    const avgDepth =
      this.trees.reduce((sum, tree) => sum + pathLength(tree, vec, 0), 0) / this.trees.length;
    const cn = cFactor(this.sampleSize);
    const score = Math.pow(2, -avgDepth / Math.max(1e-6, cn));
    return Number(Math.max(0, Math.min(1, score)).toFixed(4));
  }

  scoreFeatures(features: MotionFeatures): {
    anomalyScore: number;
    isAnomalous: boolean;
    severity: 'normal' | 'warning' | 'critical';
    contributingFeatures: FeatureContribution[];
    summary: string;
  } {
    const vec = featuresToVector(features);
    const anomalyScore = this.rawScore(vec);
    const isAnomalous = anomalyScore >= this.threshold;
    const severity: 'normal' | 'warning' | 'critical' =
      anomalyScore >= this.threshold + 0.09
        ? 'critical'
        : anomalyScore >= this.threshold
          ? 'warning'
          : 'normal';

    const rawContribs = MOTION_FEATURE_NAMES.map((name, idx) => {
      const value = vec[idx];
      const baseMean = this.featureMeans[idx] ?? 0;
      const baseStd = this.featureStds[idx] ?? 1;
      const zScore = Math.abs(value - baseMean) / baseStd;
      return {
        feature: name,
        label: MOTION_FEATURE_LABELS[name],
        value: Number(value.toFixed(4)),
        baselineMean: Number(baseMean.toFixed(4)),
        zScore: Number(zScore.toFixed(2)),
      };
    });

    const totalZ = Math.max(1e-6, rawContribs.reduce((acc, c) => acc + c.zScore, 0));
    const contributingFeatures: FeatureContribution[] = rawContribs
      .map((c) => ({
        ...c,
        contributionWeight: Number((c.zScore / totalZ).toFixed(4)),
      }))
      .sort((a, b) => b.zScore - a.zScore)
      .slice(0, 5);

    const topNames = contributingFeatures.slice(0, 2).map((c) => c.label).join(' and ');
    const summary = isAnomalous
      ? `Statistical kinematic deviation (${anomalyScore.toFixed(3)}) driven by ${topNames}; reflects irregular motion, not hostile intent.`
      : `Kinematic profile within nominal baseline envelope (score ${anomalyScore.toFixed(3)}).`;

    return {
      anomalyScore,
      isAnomalous,
      severity,
      contributingFeatures,
      summary,
    };
  }
}
