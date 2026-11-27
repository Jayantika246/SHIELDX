import type { TrackingStateRecord, TrajectoryPointRecord } from '../types.ts';
import { normalizeDeg } from './trajectoryGenerator.ts';

type Mat4 = [
  [number, number, number, number],
  [number, number, number, number],
  [number, number, number, number],
  [number, number, number, number],
];

type Vec4 = [number, number, number, number];

function mat4Mul(a: Mat4, b: Mat4): Mat4 {
  const out: Mat4 = [
    [0, 0, 0, 0],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
  ];
  for (let i = 0; i < 4; i++) {
    for (let j = 0; j < 4; j++) {
      let sum = 0;
      for (let k = 0; k < 4; k++) {
        sum += a[i][k] * b[k][j];
      }
      out[i][j] = sum;
    }
  }
  return out;
}

function mat4Transpose(a: Mat4): Mat4 {
  return [
    [a[0][0], a[1][0], a[2][0], a[3][0]],
    [a[0][1], a[1][1], a[2][1], a[3][1]],
    [a[0][2], a[1][2], a[2][2], a[3][2]],
    [a[0][3], a[1][3], a[2][3], a[3][3]],
  ];
}

function mat4Add(a: Mat4, b: Mat4): Mat4 {
  const out: Mat4 = [
    [0, 0, 0, 0],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
  ];
  for (let i = 0; i < 4; i++) {
    for (let j = 0; j < 4; j++) {
      out[i][j] = a[i][j] + b[i][j];
    }
  }
  return out;
}

function mat4Sub(a: Mat4, b: Mat4): Mat4 {
  const out: Mat4 = [
    [0, 0, 0, 0],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
  ];
  for (let i = 0; i < 4; i++) {
    for (let j = 0; j < 4; j++) {
      out[i][j] = a[i][j] - b[i][j];
    }
  }
  return out;
}

function mat4VecMul(a: Mat4, v: Vec4): Vec4 {
  return [
    a[0][0] * v[0] + a[0][1] * v[1] + a[0][2] * v[2] + a[0][3] * v[3],
    a[1][0] * v[0] + a[1][1] * v[1] + a[1][2] * v[2] + a[1][3] * v[3],
    a[2][0] * v[0] + a[2][1] * v[1] + a[2][2] * v[2] + a[2][3] * v[3],
    a[3][0] * v[0] + a[3][1] * v[1] + a[3][2] * v[2] + a[3][3] * v[3],
  ];
}

export class KalmanFilter2D {
  public state: Vec4; // [x, y, vx, vy]
  public P: Mat4;
  private processNoiseAccel: number;
  private measurementNoiseStd: number;

  constructor(
    initX: number,
    initY: number,
    initVx = 0,
    initVy = 0,
    processNoiseAccel = 0.45,
    measurementNoiseStd = 0.45,
  ) {
    this.state = [initX, initY, initVx, initVy];
    this.P = [
      [1.5, 0, 0, 0],
      [0, 1.5, 0, 0],
      [0, 0, 2.5, 0],
      [0, 0, 0, 2.5],
    ];
    this.processNoiseAccel = Math.max(0.05, processNoiseAccel);
    this.measurementNoiseStd = Math.max(0.05, measurementNoiseStd);
  }

  private buildF(dt: number): Mat4 {
    return [
      [1, 0, dt, 0],
      [0, 1, 0, dt],
      [0, 0, 1, 0],
      [0, 0, 0, 1],
    ];
  }

  private buildQ(dt: number): Mat4 {
    const q = this.processNoiseAccel * this.processNoiseAccel;
    const dt2 = dt * dt;
    const dt3 = dt2 * dt;
    const dt4 = dt3 * dt;
    return [
      [0.25 * dt4 * q, 0, 0.5 * dt3 * q, 0],
      [0, 0.25 * dt4 * q, 0, 0.5 * dt3 * q],
      [0.5 * dt3 * q, 0, dt2 * q, 0],
      [0, 0.5 * dt3 * q, 0, dt2 * q],
    ];
  }

  predict(dt: number): void {
    const F = this.buildF(dt);
    const Q = this.buildQ(dt);
    this.state = mat4VecMul(F, this.state);
    this.P = mat4Add(mat4Mul(mat4Mul(F, this.P), mat4Transpose(F)), Q);
  }

  mahalanobisDistanceSq(measX: number, measY: number): number {
    const r = this.measurementNoiseStd * this.measurementNoiseStd;
    const y0 = measX - this.state[0];
    const y1 = measY - this.state[1];
    const s00 = this.P[0][0] + r;
    const s01 = this.P[0][1];
    const s10 = this.P[1][0];
    const s11 = this.P[1][1] + r;
    const det = s00 * s11 - s01 * s10;
    if (Math.abs(det) < 1e-9) return 1e6;
    const inv00 = s11 / det;
    const inv01 = -s01 / det;
    const inv10 = -s10 / det;
    const inv11 = s00 / det;
    return y0 * (inv00 * y0 + inv01 * y1) + y1 * (inv10 * y0 + inv11 * y1);
  }

  update(measX: number, measY: number): { innovationKm: number; uncertaintyKm: number; confidence: number } {
    const r = this.measurementNoiseStd * this.measurementNoiseStd;
    const y0 = measX - this.state[0];
    const y1 = measY - this.state[1];
    const innovationKm = Math.hypot(y0, y1);

    // Innovation covariance S = H P H^T + R (2x2)
    const s00 = this.P[0][0] + r;
    const s01 = this.P[0][1];
    const s10 = this.P[1][0];
    const s11 = this.P[1][1] + r;
    const det = Math.max(1e-9, s00 * s11 - s01 * s10);

    const invS00 = s11 / det;
    const invS01 = -s01 / det;
    const invS10 = -s10 / det;
    const invS11 = s00 / det;

    // Kalman gain K = P H^T S^-1 (4x2)
    const K: [[number, number], [number, number], [number, number], [number, number]] = [
      [this.P[0][0] * invS00 + this.P[0][1] * invS10, this.P[0][0] * invS01 + this.P[0][1] * invS11],
      [this.P[1][0] * invS00 + this.P[1][1] * invS10, this.P[1][0] * invS01 + this.P[1][1] * invS11],
      [this.P[2][0] * invS00 + this.P[2][1] * invS10, this.P[2][0] * invS01 + this.P[2][1] * invS11],
      [this.P[3][0] * invS00 + this.P[3][1] * invS10, this.P[3][0] * invS01 + this.P[3][1] * invS11],
    ];

    // State update: x = x + K y
    this.state = [
      this.state[0] + K[0][0] * y0 + K[0][1] * y1,
      this.state[1] + K[1][0] * y0 + K[1][1] * y1,
      this.state[2] + K[2][0] * y0 + K[2][1] * y1,
      this.state[3] + K[3][0] * y0 + K[3][1] * y1,
    ];

    // KH (4x4) where H = [I_2 | 0]
    const KH: Mat4 = [
      [K[0][0], K[0][1], 0, 0],
      [K[1][0], K[1][1], 0, 0],
      [K[2][0], K[2][1], 0, 0],
      [K[3][0], K[3][1], 0, 0],
    ];
    const I4: Mat4 = [
      [1, 0, 0, 0],
      [0, 1, 0, 0],
      [0, 0, 1, 0],
      [0, 0, 0, 1],
    ];
    this.P = mat4Mul(mat4Sub(I4, KH), this.P);

    const uncertaintyKm = Math.sqrt(Math.max(0.001, this.P[0][0] + this.P[1][1]));
    const confidence = Math.max(0.15, Math.min(0.995, Math.exp(-0.18 * innovationKm - 0.12 * uncertaintyKm)));
    return { innovationKm, uncertaintyKm, confidence };
  }

  forecastHorizon(steps: number, dt: number, startTimeSec: number) {
    // Non-mutating state-space extrapolation with growing covariance
    let s: Vec4 = [...this.state];
    let p: Mat4 = [
      [...this.P[0]],
      [...this.P[1]],
      [...this.P[2]],
      [...this.P[3]],
    ];
    const F = this.buildF(dt);
    const Q = this.buildQ(dt);
    const out = [];
    for (let k = 1; k <= steps; k++) {
      s = mat4VecMul(F, s);
      p = mat4Add(mat4Mul(mat4Mul(F, p), mat4Transpose(F)), Q);
      const radius95 = 1.96 * Math.sqrt(Math.max(0.01, p[0][0] + p[1][1]));
      out.push({
        stepOffset: k,
        timestampSec: Number((startTimeSec + k * dt).toFixed(3)),
        x: Number(s[0].toFixed(4)),
        y: Number(s[1].toFixed(4)),
        uncertaintyRadiusKm: Number(radius95.toFixed(4)),
      });
    }
    return out;
  }
}

/**
 * Runs 2D Kalman Filtering + Global Nearest-Neighbor data association across
 * simultaneous multi-object observation frames.
 */
export function runMultiObjectKalmanTracking(
  simulationId: string,
  pointsByObject: Map<string, TrajectoryPointRecord[]>,
  measurementNoiseKm: number,
  processNoiseAccel = 0.55,
): Map<string, TrackingStateRecord[]> {
  const objectIds = Array.from(pointsByObject.keys());
  const results = new Map<string, TrackingStateRecord[]>();
  const filters = new Map<string, KalmanFilter2D>();

  if (objectIds.length === 0) return results;

  const maxSteps = Math.max(...objectIds.map((id) => pointsByObject.get(id)?.length ?? 0));

  for (const id of objectIds) {
    results.set(id, []);
    const pts = pointsByObject.get(id)!;
    if (pts.length > 0) {
      const p0 = pts[0];
      const p1 = pts[1];
      const dt = p1 ? Math.max(0.05, p1.timestampSec - p0.timestampSec) : 1;
      const vx0 = p1 ? (p1.observedX - p0.observedX) / dt : 0;
      const vy0 = p1 ? (p1.observedY - p0.observedY) / dt : 0;
      filters.set(id, new KalmanFilter2D(p0.observedX, p0.observedY, vx0, vy0, processNoiseAccel, measurementNoiseKm));
    }
  }

  for (let step = 0; step < maxSteps; step++) {
    const observations: Array<{ trueOwnerId: string; pt: TrajectoryPointRecord }> = [];
    for (const id of objectIds) {
      const pt = pointsByObject.get(id)?.[step];
      if (pt) observations.push({ trueOwnerId: id, pt });
    }

    if (step === 0) {
      for (const { trueOwnerId, pt } of observations) {
        const kf = filters.get(trueOwnerId)!;
        const speed = Math.hypot(kf.state[2], kf.state[3]);
        const heading = normalizeDeg((Math.atan2(kf.state[3], kf.state[2]) * 180) / Math.PI);
        results.get(trueOwnerId)!.push({
          simulationId,
          objectId: trueOwnerId,
          stepIndex: pt.stepIndex,
          timestampSec: pt.timestampSec,
          estX: Number(kf.state[0].toFixed(4)),
          estY: Number(kf.state[1].toFixed(4)),
          estVx: Number(kf.state[2].toFixed(4)),
          estVy: Number(kf.state[3].toFixed(4)),
          estHeadingDeg: Number(heading.toFixed(2)),
          estSpeedKmPerSec: Number(speed.toFixed(4)),
          positionUncertaintyKm: Number(Math.sqrt(kf.P[0][0] + kf.P[1][1]).toFixed(4)),
          innovationKm: 0,
          trackingConfidence: 0.72,
          trackStatus: 'tentative',
        });
      }
      continue;
    }

    // Predict all active tracks
    for (const { trueOwnerId, pt } of observations) {
      const prevPt = pointsByObject.get(trueOwnerId)?.[step - 1];
      const dt = prevPt ? Math.max(0.05, pt.timestampSec - prevPt.timestampSec) : 1;
      filters.get(trueOwnerId)?.predict(dt);
    }

    // Global Nearest-Neighbor (GNN) Mahalanobis assignment across tracks & observations
    const pairs: Array<{ trackId: string; obsIdx: number; distSq: number }> = [];
    for (const trackId of objectIds) {
      const kf = filters.get(trackId);
      if (!kf) continue;
      observations.forEach((obs, obsIdx) => {
        const distSq = kf.mahalanobisDistanceSq(obs.pt.observedX, obs.pt.observedY);
        pairs.push({ trackId, obsIdx, distSq });
      });
    }
    pairs.sort((a, b) => a.distSq - b.distSq);

    const assignedTracks = new Set<string>();
    const assignedObs = new Set<number>();

    for (const pair of pairs) {
      if (assignedTracks.has(pair.trackId) || assignedObs.has(pair.obsIdx)) continue;
      assignedTracks.add(pair.trackId);
      assignedObs.add(pair.obsIdx);

      const obs = observations[pair.obsIdx];
      const kf = filters.get(pair.trackId)!;
      const { innovationKm, uncertaintyKm, confidence } = kf.update(obs.pt.observedX, obs.pt.observedY);
      const speed = Math.hypot(kf.state[2], kf.state[3]);
      const heading = normalizeDeg((Math.atan2(kf.state[3], kf.state[2]) * 180) / Math.PI);

      results.get(pair.trackId)!.push({
        simulationId,
        objectId: pair.trackId,
        stepIndex: obs.pt.stepIndex,
        timestampSec: obs.pt.timestampSec,
        estX: Number(kf.state[0].toFixed(4)),
        estY: Number(kf.state[1].toFixed(4)),
        estVx: Number(kf.state[2].toFixed(4)),
        estVy: Number(kf.state[3].toFixed(4)),
        estHeadingDeg: Number(heading.toFixed(2)),
        estSpeedKmPerSec: Number(speed.toFixed(4)),
        positionUncertaintyKm: Number(uncertaintyKm.toFixed(4)),
        innovationKm: Number(innovationKm.toFixed(4)),
        trackingConfidence: Number(confidence.toFixed(4)),
        trackStatus: step < 3 ? 'tentative' : innovationKm > 4.5 ? 'coasting' : 'acquired',
      });
    }
  }

  return results;
}
