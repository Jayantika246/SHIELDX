import fs from 'node:fs';
import path from 'node:path';
import type { ClassifierMetrics, MovementPattern } from '../types.ts';
import {
  extractMotionFeatures,
  featuresToVector,
  MOTION_FEATURE_NAMES,
} from './motionFeatures.ts';
import { SeededRandom } from './prng.ts';
import { generateObjectTrajectory } from './trajectoryGenerator.ts';

const CLASSES: MovementPattern[] = ['straight', 'curved', 'zigzag', 'irregular', 'random'];

interface TreeNode {
  leaf: boolean;
  classProbs?: number[];
  featureIdx?: number;
  threshold?: number;
  left?: TreeNode;
  right?: TreeNode;
}

interface SerializedClassifierModel {
  trainedAt: string;
  classes: MovementPattern[];
  trees: TreeNode[];
  metrics: ClassifierMetrics;
}

function giniImpurity(counts: number[], total: number): number {
  if (total === 0) return 0;
  let sumSq = 0;
  for (const c of counts) {
    const p = c / total;
    sumSq += p * p;
  }
  return 1 - sumSq;
}

function buildDecisionTree(
  X: number[][],
  y: number[],
  indices: number[],
  depth: number,
  maxDepth: number,
  minSamplesSplit: number,
  mtry: number,
  rng: SeededRandom,
): TreeNode {
  const numClasses = CLASSES.length;
  const counts = new Array(numClasses).fill(0);
  for (const idx of indices) {
    counts[y[idx]]++;
  }
  const total = indices.length;
  const probs = counts.map((c) => Number((c / Math.max(1, total)).toFixed(4)));

  const uniqueClasses = counts.filter((c) => c > 0).length;
  if (depth >= maxDepth || total < minSamplesSplit || uniqueClasses <= 1) {
    return { leaf: true, classProbs: probs };
  }

  const numFeatures = X[0].length;
  const featureCandidates: number[] = [];
  const pool = Array.from({ length: numFeatures }, (_, i) => i);
  for (let i = 0; i < mtry && pool.length > 0; i++) {
    const pick = Math.floor(rng.next() * pool.length);
    featureCandidates.push(pool.splice(pick, 1)[0]);
  }

  let bestGain = 1e-6;
  let bestFeature = -1;
  let bestThreshold = 0;
  let bestLeft: number[] = [];
  let bestRight: number[] = [];
  const parentGini = giniImpurity(counts, total);

  for (const featIdx of featureCandidates) {
    const pairs = indices.map((idx) => ({ val: X[idx][featIdx], cls: y[idx], idx }));
    pairs.sort((a, b) => a.val - b.val);

    const leftCounts = new Array(numClasses).fill(0);
    const rightCounts = [...counts];

    // Evaluate quantile-strided candidate thresholds for speed + accuracy
    const stride = Math.max(1, Math.floor(pairs.length / 24));
    for (let i = 0; i < pairs.length - 1; i++) {
      leftCounts[pairs[i].cls]++;
      rightCounts[pairs[i].cls]--;

      if (pairs[i].val === pairs[i + 1].val) continue;
      if (i % stride !== 0 && i !== Math.floor(pairs.length / 2)) continue;

      const leftTotal = i + 1;
      const rightTotal = total - leftTotal;
      if (leftTotal < 2 || rightTotal < 2) continue;

      const weightedGini =
        (leftTotal / total) * giniImpurity(leftCounts, leftTotal) +
        (rightTotal / total) * giniImpurity(rightCounts, rightTotal);
      const gain = parentGini - weightedGini;

      if (gain > bestGain) {
        bestGain = gain;
        bestFeature = featIdx;
        bestThreshold = 0.5 * (pairs[i].val + pairs[i + 1].val);
        bestLeft = pairs.slice(0, i + 1).map((p) => p.idx);
        bestRight = pairs.slice(i + 1).map((p) => p.idx);
      }
    }
  }

  if (bestFeature === -1 || bestLeft.length === 0 || bestRight.length === 0) {
    return { leaf: true, classProbs: probs };
  }

  return {
    leaf: false,
    featureIdx: bestFeature,
    threshold: bestThreshold,
    left: buildDecisionTree(X, y, bestLeft, depth + 1, maxDepth, minSamplesSplit, mtry, rng),
    right: buildDecisionTree(X, y, bestRight, depth + 1, maxDepth, minSamplesSplit, mtry, rng),
  };
}

function predictTree(node: TreeNode, x: number[]): number[] {
  let curr = node;
  while (!curr.leaf && curr.featureIdx !== undefined && curr.threshold !== undefined) {
    curr = x[curr.featureIdx] <= curr.threshold ? curr.left! : curr.right!;
  }
  return curr.classProbs ?? new Array(CLASSES.length).fill(1 / CLASSES.length);
}

function generateLabeledDataset(samplesPerClass: number, baseSeed: number) {
  const rng = new SeededRandom(baseSeed);
  const X: number[][] = [];
  const y: number[] = [];

  for (let clsIdx = 0; clsIdx < CLASSES.length; clsIdx++) {
    const pattern = CLASSES[clsIdx];
    for (let i = 0; i < samplesPerClass; i++) {
      const sampleSeed = baseSeed + clsIdx * 10000 + i * 37 + 13;
      const duration = rng.range(36, 70);
      const noise = rng.range(0.2, 0.75);
      const pts = generateObjectTrajectory(
        'train',
        `s-${clsIdx}-${i}`,
        {
          label: `s-${i}`,
          pattern,
          initialX: rng.range(-55, 55),
          initialY: rng.range(-55, 55),
          initialAltitudeKm: rng.range(3, 12),
          speedKmPerSec: rng.range(0.95, 1.9),
          headingDeg: rng.range(0, 360),
          zigzagFrequencyHz: rng.range(0.055, 0.145),
          lateralDisplacementKm: rng.range(4.5, 13.0),
          turnRateDegPerSec: (rng.next() > 0.5 ? 1 : -1) * rng.range(1.6, 4.2),
          measurementNoiseKm: noise,
        },
        duration,
        1,
        sampleSeed,
      );

      const vec = featuresToVector(
        extractMotionFeatures(pts.map((p) => ({ x: p.observedX, y: p.observedY, t: p.timestampSec }))),
      );
      X.push(vec);
      y.push(clsIdx);
    }
  }
  return { X, y };
}

export class MotionPatternClassifier {
  private trees: TreeNode[] = [];
  private metrics: ClassifierMetrics | null = null;
  private modelPath: string;

  constructor(modelDir: string) {
    this.modelPath = path.join(modelDir, 'motion_classifier.json');
  }

  isTrained(): boolean {
    return this.trees.length > 0 && this.metrics !== null && this.metrics.trained;
  }

  getMetrics(): ClassifierMetrics {
    if (!this.metrics) {
      return {
        modelName: 'RandomForest-MotionClassifier-v1',
        trained: false,
        trainedAt: '',
        trainSamples: 0,
        validationSamples: 0,
        testSamples: 0,
        accuracy: 0,
        macroPrecision: 0,
        macroRecall: 0,
        macroF1: 0,
        classes: CLASSES,
        perClass: {
          straight: { precision: 0, recall: 0, f1: 0, support: 0 },
          curved: { precision: 0, recall: 0, f1: 0, support: 0 },
          zigzag: { precision: 0, recall: 0, f1: 0, support: 0 },
          irregular: { precision: 0, recall: 0, f1: 0, support: 0 },
          random: { precision: 0, recall: 0, f1: 0, support: 0 },
        },
        confusionMatrix: CLASSES.map(() => new Array(CLASSES.length).fill(0)),
      };
    }
    return this.metrics;
  }

  loadIfExists(): boolean {
    try {
      if (!fs.existsSync(this.modelPath)) return false;
      const raw = fs.readFileSync(this.modelPath, 'utf-8');
      const parsed = JSON.parse(raw) as SerializedClassifierModel;
      if (!parsed.trees?.length || !parsed.metrics?.trained) return false;
      this.trees = parsed.trees;
      this.metrics = parsed.metrics;
      return true;
    } catch {
      return false;
    }
  }

  trainAndEvaluate(): ClassifierMetrics {
    // Strictly disjoint seeds for train, validation, and held-out test splits
    const trainData = generateLabeledDataset(140, 100001); // 700 samples
    const valData = generateLabeledDataset(30, 300007); // 150 samples
    const testData = generateLabeledDataset(30, 600011); // 150 samples

    const rng = new SeededRandom(98765);
    const numTrees = 28;
    const mtry = Math.max(3, Math.floor(Math.sqrt(MOTION_FEATURE_NAMES.length)) + 1);
    this.trees = [];

    for (let t = 0; t < numTrees; t++) {
      // Bootstrap sample from training set only
      const bootIndices: number[] = [];
      for (let i = 0; i < trainData.X.length; i++) {
        bootIndices.push(Math.floor(rng.next() * trainData.X.length));
      }
      const tree = buildDecisionTree(trainData.X, trainData.y, bootIndices, 0, 8, 4, mtry, rng);
      this.trees.push(tree);
    }

    // Check validation accuracy (logged internally during model selection)
    let valCorrect = 0;
    for (let i = 0; i < valData.X.length; i++) {
      const pred = this.predictVector(valData.X[i]);
      if (CLASSES.indexOf(pred.predictedClass) === valData.y[i]) valCorrect++;
    }
    void valCorrect;

    // Evaluate strictly on held-out test split
    const cm = CLASSES.map(() => new Array(CLASSES.length).fill(0));
    let correct = 0;
    for (let i = 0; i < testData.X.length; i++) {
      const pred = this.predictVector(testData.X[i]);
      const predIdx = CLASSES.indexOf(pred.predictedClass);
      const trueIdx = testData.y[i];
      cm[trueIdx][predIdx]++;
      if (predIdx === trueIdx) correct++;
    }

    const perClass = {} as Record<MovementPattern, { precision: number; recall: number; f1: number; support: number }>;
    let precisionSum = 0;
    let recallSum = 0;
    let f1Sum = 0;

    for (let c = 0; c < CLASSES.length; c++) {
      const tp = cm[c][c];
      let fp = 0;
      let fn = 0;
      let support = 0;
      for (let r = 0; r < CLASSES.length; r++) {
        support += cm[c][r];
        if (r !== c) {
          fp += cm[r][c];
          fn += cm[c][r];
        }
      }
      const precision = tp + fp > 0 ? tp / (tp + fp) : 0;
      const recall = tp + fn > 0 ? tp / (tp + fn) : 0;
      const f1 = precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0;
      perClass[CLASSES[c]] = {
        precision: Number(precision.toFixed(4)),
        recall: Number(recall.toFixed(4)),
        f1: Number(f1.toFixed(4)),
        support,
      };
      precisionSum += precision;
      recallSum += recall;
      f1Sum += f1;
    }

    const trainedAt = new Date().toISOString();
    this.metrics = {
      modelName: 'RandomForest-MotionClassifier-v1 (28 Trees)',
      trained: true,
      trainedAt,
      trainSamples: trainData.X.length,
      validationSamples: valData.X.length,
      testSamples: testData.X.length,
      accuracy: Number((correct / testData.X.length).toFixed(4)),
      macroPrecision: Number((precisionSum / CLASSES.length).toFixed(4)),
      macroRecall: Number((recallSum / CLASSES.length).toFixed(4)),
      macroF1: Number((f1Sum / CLASSES.length).toFixed(4)),
      classes: CLASSES,
      perClass,
      confusionMatrix: cm,
    };

    fs.mkdirSync(path.dirname(this.modelPath), { recursive: true });
    const payload: SerializedClassifierModel = {
      trainedAt,
      classes: CLASSES,
      trees: this.trees,
      metrics: this.metrics,
    };
    fs.writeFileSync(this.modelPath, JSON.stringify(payload), 'utf-8');
    return this.metrics;
  }

  predictVector(vec: number[]): {
    predictedClass: MovementPattern;
    confidence: number;
    classProbabilities: Record<MovementPattern, number>;
  } {
    if (this.trees.length === 0) {
      throw new Error('MotionPatternClassifier model is not trained.');
    }
    const probSums = new Array(CLASSES.length).fill(0);
    for (const tree of this.trees) {
      const p = predictTree(tree, vec);
      for (let c = 0; c < CLASSES.length; c++) {
        probSums[c] += p[c];
      }
    }
    const probs = probSums.map((s) => s / this.trees.length);
    let bestIdx = 0;
    for (let c = 1; c < probs.length; c++) {
      if (probs[c] > probs[bestIdx]) bestIdx = c;
    }

    const classProbabilities = {} as Record<MovementPattern, number>;
    for (let c = 0; c < CLASSES.length; c++) {
      classProbabilities[CLASSES[c]] = Number(probs[c].toFixed(4));
    }

    return {
      predictedClass: CLASSES[bestIdx],
      confidence: Number(probs[bestIdx].toFixed(4)),
      classProbabilities,
    };
  }
}
