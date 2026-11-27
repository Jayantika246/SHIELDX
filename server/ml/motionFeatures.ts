import type { MotionFeatures } from '../types.ts';

export interface Point2DWithTime {
  x: number;
  y: number;
  t: number;
}

export const MOTION_FEATURE_NAMES: Array<keyof MotionFeatures> = [
  'directionChanges',
  'headingVariation',
  'meanCurvature',
  'maxCurvature',
  'lateralDisplacement',
  'sinuosity',
  'velocityMean',
  'velocityVariation',
  'accelerationVariation',
  'pathIrregularity',
  'movementConsistency',
  'zigzagAlternationScore',
];

export const MOTION_FEATURE_LABELS: Record<keyof MotionFeatures, string> = {
  directionChanges: 'Direction Changes',
  headingVariation: 'Heading Variation (rad/s)',
  meanCurvature: 'Mean Curvature (1/km)',
  maxCurvature: 'Peak Curvature (1/km)',
  lateralDisplacement: 'Lateral Displacement (km)',
  sinuosity: 'Path Sinuosity Ratio',
  velocityMean: 'Mean Speed (km/s)',
  velocityVariation: 'Velocity CV',
  accelerationVariation: 'Acceleration StdDev',
  pathIrregularity: 'Path Irregularity Index',
  movementConsistency: 'Heading Consistency',
  zigzagAlternationScore: 'Zigzag Alternation Score',
};

function wrapAngleRad(a: number): number {
  let out = a;
  while (out > Math.PI) out -= 2 * Math.PI;
  while (out < -Math.PI) out += 2 * Math.PI;
  return out;
}

function mean(arr: number[]): number {
  if (arr.length === 0) return 0;
  return arr.reduce((acc, v) => acc + v, 0) / arr.length;
}

function stdDev(arr: number[]): number {
  if (arr.length < 2) return 0;
  const m = mean(arr);
  const variance = arr.reduce((acc, v) => acc + (v - m) * (v - m), 0) / arr.length;
  return Math.sqrt(variance);
}

/**
 * Extracts 12 physical, geometric, and kinematic trajectory features from a sequence of (x, y, t) points.
 * Designed specifically to discriminate Straight, Curved, Zigzag, Irregular, and Random paths.
 */
export function extractMotionFeatures(points: Point2DWithTime[]): MotionFeatures {
  if (points.length < 5) {
    return {
      directionChanges: 0,
      headingVariation: 0,
      meanCurvature: 0,
      maxCurvature: 0,
      lateralDisplacement: 0,
      sinuosity: 1,
      velocityMean: 0,
      velocityVariation: 0,
      accelerationVariation: 0,
      pathIrregularity: 0,
      movementConsistency: 1,
      zigzagAlternationScore: 0,
    };
  }

  // Smooth lightly with a 3-point moving average to reduce high-frequency radar sensor jitter
  // while preserving maneuvers and zigzag turning peaks.
  const smoothed: Point2DWithTime[] = points.map((p, idx) => {
    if (idx === 0 || idx === points.length - 1) return p;
    const prev = points[idx - 1];
    const next = points[idx + 1];
    return {
      x: 0.25 * prev.x + 0.5 * p.x + 0.25 * next.x,
      y: 0.25 * prev.y + 0.5 * p.y + 0.25 * next.y,
      t: p.t,
    };
  });

  const speeds: number[] = [];
  const headings: number[] = [];
  const dts: number[] = [];
  let totalPathLength = 0;

  for (let i = 1; i < smoothed.length; i++) {
    const dx = smoothed[i].x - smoothed[i - 1].x;
    const dy = smoothed[i].y - smoothed[i - 1].y;
    const dt = Math.max(0.05, smoothed[i].t - smoothed[i - 1].t);
    const dist = Math.hypot(dx, dy);
    totalPathLength += dist;
    speeds.push(dist / dt);
    headings.push(Math.atan2(dy, dx));
    dts.push(dt);
  }

  const signedTurnRates: number[] = [];
  const signedTurnAngles: number[] = [];
  const accelerations: number[] = [];

  for (let i = 1; i < headings.length; i++) {
    const dHeading = wrapAngleRad(headings[i] - headings[i - 1]);
    const avgDt = 0.5 * (dts[i] + dts[i - 1]);
    signedTurnAngles.push(dHeading);
    signedTurnRates.push(dHeading / avgDt);
    accelerations.push((speeds[i] - speeds[i - 1]) / avgDt);
  }

  // Menger curvature over triplets
  const curvatures: number[] = [];
  for (let i = 1; i < smoothed.length - 1; i++) {
    const p1 = smoothed[i - 1];
    const p2 = smoothed[i];
    const p3 = smoothed[i + 1];
    const a = Math.hypot(p2.x - p1.x, p2.y - p1.y);
    const b = Math.hypot(p3.x - p2.x, p3.y - p2.y);
    const c = Math.hypot(p3.x - p1.x, p3.y - p1.y);
    const area2 = Math.abs((p2.x - p1.x) * (p3.y - p1.y) - (p2.y - p1.y) * (p3.x - p1.x));
    const denom = a * b * c;
    if (denom > 1e-6) {
      curvatures.push(area2 / denom);
    }
  }

  // Significant direction changes (cumulative turn > 22 deg or sharp single-step turn)
  let directionChanges = 0;
  let accumTurn = 0;
  let lastTurnSign = 0;
  for (let i = 0; i < signedTurnAngles.length; i++) {
    const ang = signedTurnAngles[i];
    if (Math.abs(ang) > 0.35) {
      directionChanges++;
      lastTurnSign = Math.sign(ang);
      accumTurn = 0;
    } else {
      accumTurn += ang;
      if (Math.abs(accumTurn) > 0.42 && Math.sign(accumTurn) !== lastTurnSign) {
        directionChanges++;
        lastTurnSign = Math.sign(accumTurn);
        accumTurn = 0;
      }
    }
  }

  // Lateral displacement relative to start-to-end chord
  const start = smoothed[0];
  const end = smoothed[smoothed.length - 1];
  const chordDx = end.x - start.x;
  const chordDy = end.y - start.y;
  const chordLen = Math.max(0.01, Math.hypot(chordDx, chordDy));

  const signedLateralOffsets: number[] = [];
  let maxLateralDisp = 0;
  for (const p of smoothed) {
    const cross = (p.x - start.x) * chordDy - (p.y - start.y) * chordDx;
    const lat = cross / chordLen;
    signedLateralOffsets.push(lat);
    if (Math.abs(lat) > maxLateralDisp) maxLateralDisp = Math.abs(lat);
  }

  // Zigzag alternation score: measures periodic sign alternation of lateral turn rate & cross-track offset
  // High for zigzag (alternating positive/negative turns of similar magnitude), low for curved (one-sided) & straight (~0)
  let signAlternations = 0;
  let prevSignificantSign = 0;
  const significantTurnMags: number[] = [];
  for (const r of signedTurnRates) {
    if (Math.abs(r) > 0.06) {
      const s = Math.sign(r);
      significantTurnMags.push(Math.abs(r));
      if (prevSignificantSign !== 0 && s !== prevSignificantSign) {
        signAlternations++;
      }
      prevSignificantSign = s;
    }
  }
  const turnSignBalance =
    signedTurnRates.length > 0
      ? 1 - Math.abs(signedTurnRates.reduce((acc, r) => acc + Math.sign(r), 0)) / signedTurnRates.length
      : 0;
  const turnRegularity =
    significantTurnMags.length > 2 ? 1 / (1 + stdDev(significantTurnMags) / Math.max(0.05, mean(significantTurnMags))) : 0;
  const zigzagAlternationScore = Math.min(
    1,
    (signAlternations / Math.max(4, smoothed.length * 0.14)) * (0.5 + 0.5 * turnSignBalance) * (0.4 + 0.6 * turnRegularity),
  );

  // Path irregularity: second-difference jitter normalized by speed
  const secondDiffs: number[] = [];
  for (let i = 1; i < smoothed.length - 1; i++) {
    const d2x = smoothed[i + 1].x - 2 * smoothed[i].x + smoothed[i - 1].x;
    const d2y = smoothed[i + 1].y - 2 * smoothed[i].y + smoothed[i - 1].y;
    secondDiffs.push(Math.hypot(d2x, d2y));
  }
  const pathIrregularity = mean(secondDiffs) / Math.max(0.05, mean(speeds));

  // Movement consistency: mean cosine similarity between consecutive heading vectors
  let cosSum = 0;
  for (let i = 1; i < headings.length; i++) {
    cosSum += Math.cos(headings[i] - headings[i - 1]);
  }
  const movementConsistency = headings.length > 1 ? cosSum / (headings.length - 1) : 1;

  const velocityMean = mean(speeds);
  const velocityVariation = velocityMean > 1e-4 ? stdDev(speeds) / velocityMean : 0;
  const sortedCurv = [...curvatures].sort((a, b) => a - b);
  const p95Idx = Math.min(sortedCurv.length - 1, Math.floor(sortedCurv.length * 0.95));

  return {
    directionChanges: Number(directionChanges.toFixed(2)),
    headingVariation: Number(stdDev(signedTurnRates).toFixed(4)),
    meanCurvature: Number(mean(curvatures).toFixed(4)),
    maxCurvature: Number((sortedCurv[p95Idx] ?? 0).toFixed(4)),
    lateralDisplacement: Number(maxLateralDisp.toFixed(4)),
    sinuosity: Number(Math.min(12, totalPathLength / chordLen).toFixed(4)),
    velocityMean: Number(velocityMean.toFixed(4)),
    velocityVariation: Number(velocityVariation.toFixed(4)),
    accelerationVariation: Number(stdDev(accelerations).toFixed(4)),
    pathIrregularity: Number(pathIrregularity.toFixed(4)),
    movementConsistency: Number(movementConsistency.toFixed(4)),
    zigzagAlternationScore: Number(zigzagAlternationScore.toFixed(4)),
  };
}

export function featuresToVector(f: MotionFeatures): number[] {
  return MOTION_FEATURE_NAMES.map((k) => f[k]);
}
