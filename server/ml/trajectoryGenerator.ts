import type {
  MovementPattern,
  ObjectTrajectoryConfig,
  SimulationConfig,
  TrajectoryPointRecord,
} from '../types.ts';
import { SeededRandom } from './prng.ts';

const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;
const ARENA_BOUND_KM = 92;

export function normalizeDeg(deg: number): number {
  const mod = deg % 360;
  return mod < 0 ? mod + 360 : mod;
}

/**
 * Smooth periodic triangle-like wave with C1-continuous corners via tanh shaping.
 * Produces crisp, realistic alternating lateral zigzag maneuvers without discontinuous jumps.
 */
function smoothZigzagWave(phaseRad: number, sharpness = 2.8): number {
  const s = Math.sin(phaseRad);
  return Math.tanh(sharpness * s) / Math.tanh(sharpness);
}

function smoothZigzagDerivative(phaseRad: number, sharpness = 2.8): number {
  const s = Math.sin(phaseRad);
  const c = Math.cos(phaseRad);
  const th = Math.tanh(sharpness * s);
  return (sharpness * (1 - th * th) * c) / Math.tanh(sharpness);
}

export function generateObjectTrajectory(
  simulationId: string,
  objectId: string,
  config: ObjectTrajectoryConfig,
  durationSec: number,
  samplingHz: number,
  seed: number,
): TrajectoryPointRecord[] {
  const rng = new SeededRandom(seed);
  const dt = 1 / Math.max(0.2, samplingHz);
  const totalSteps = Math.max(12, Math.floor(durationSec * samplingHz) + 1);
  const points: TrajectoryPointRecord[] = [];

  const baseHeadingRad = config.headingDeg * DEG_TO_RAD;
  const fwdX = Math.cos(baseHeadingRad);
  const fwdY = Math.sin(baseHeadingRad);
  const perpX = -fwdY;
  const perpY = fwdX;

  let x = config.initialX;
  let y = config.initialY;
  let headingRad = baseHeadingRad;
  let speed = Math.max(0.08, config.speedKmPerSec);
  let altitude = config.initialAltitudeKm;

  // Irregular / stochastic state variables
  let ouHeadingOffset = 0;
  let ouSpeedOffset = 0;
  let nextJumpTime = rng.range(4, 11);
  let jumpAngleTarget = 0;

  // Random walk bounded state
  let rwVx = fwdX * speed;
  let rwVy = fwdY * speed;

  // Zigzag phase jitter so synthetic zigzags have natural variation
  const zzPhaseOffset = rng.range(0, Math.PI * 2);
  const zzFreqRad = 2 * Math.PI * Math.max(0.03, config.zigzagFrequencyHz);
  const zzAmp = Math.max(1.2, config.lateralDisplacementKm);

  // Curved turn modulation
  const turnSign = rng.next() > 0.5 ? 1 : -1;
  const baseTurnRadPerSec =
    (Math.abs(config.turnRateDegPerSec) > 0.2 ? config.turnRateDegPerSec : turnSign * 2.4) * DEG_TO_RAD;

  // Keep straight anchor position
  let anchorX = config.initialX;
  let anchorY = config.initialY;

  for (let step = 0; step < totalSteps; step++) {
    const t = Number((step * dt).toFixed(3));
    let vx = 0;
    let vy = 0;

    if (step > 0) {
      switch (config.pattern) {
        case 'straight': {
          const microDrift = rng.gaussian(0, 0.0025);
          headingRad += microDrift;
          const stepSpeed = Math.max(0.05, speed + rng.gaussian(0, speed * 0.015));
          vx = Math.cos(headingRad) * stepSpeed;
          vy = Math.sin(headingRad) * stepSpeed;
          x += vx * dt;
          y += vy * dt;
          break;
        }

        case 'curved': {
          // Smooth constant turn rate with gentle sinusoidal bank modulation
          const omega = baseTurnRadPerSec * (1 + 0.18 * Math.sin(0.08 * t));
          headingRad += omega * dt + rng.gaussian(0, 0.003);
          const stepSpeed = Math.max(0.05, speed * (1 + 0.04 * Math.sin(0.05 * t)));
          vx = Math.cos(headingRad) * stepSpeed;
          vy = Math.sin(headingRad) * stepSpeed;
          x += vx * dt;
          y += vy * dt;
          break;
        }

        case 'zigzag': {
          // Advance along primary axis while oscillating laterally with controlled stochastic jitter
          const phase = zzFreqRad * t + zzPhaseOffset;
          const envelope = 1 + 0.14 * Math.sin(0.11 * t + 0.7);
          const forwardSpeed = speed * 0.85;
          anchorX += fwdX * forwardSpeed * dt;
          anchorY += fwdY * forwardSpeed * dt;

          const latPos = zzAmp * envelope * smoothZigzagWave(phase, 2.7);
          const latVel = zzAmp * envelope * zzFreqRad * smoothZigzagDerivative(phase, 2.7);

          const nextX = anchorX + perpX * latPos + rng.gaussian(0, 0.04);
          const nextY = anchorY + perpY * latPos + rng.gaussian(0, 0.04);
          vx = fwdX * forwardSpeed + perpX * latVel;
          vy = fwdY * forwardSpeed + perpY * latVel;
          x = nextX;
          y = nextY;
          headingRad = Math.atan2(vy, vx);
          break;
        }

        case 'irregular': {
          // Ornstein-Uhlenbeck velocity + Poisson abrupt maneuver jumps
          if (t >= nextJumpTime) {
            jumpAngleTarget += rng.range(-1.35, 1.35);
            if (Math.abs(jumpAngleTarget) < 0.45) {
              jumpAngleTarget = (rng.next() > 0.5 ? 1 : -1) * rng.range(0.55, 1.25);
            }
            ouSpeedOffset = rng.range(-speed * 0.45, speed * 0.65);
            nextJumpTime = t + rng.range(3.5, 9.5);
          }
          ouHeadingOffset += 0.65 * (jumpAngleTarget - ouHeadingOffset) * dt + rng.gaussian(0, 0.12) * Math.sqrt(dt);
          ouSpeedOffset += -0.45 * ouSpeedOffset * dt + rng.gaussian(0, speed * 0.18) * Math.sqrt(dt);

          const curHeading = baseHeadingRad + ouHeadingOffset;
          const curSpeed = Math.max(0.08, speed + ouSpeedOffset);
          vx = Math.cos(curHeading) * curSpeed;
          vy = Math.sin(curHeading) * curSpeed;
          x += vx * dt;
          y += vy * dt;
          headingRad = curHeading;
          break;
        }

        case 'random': {
          // Bounded Ornstein-Uhlenbeck stochastic walk with soft boundary repulsion
          const restoreX = -0.025 * x;
          const restoreY = -0.025 * y;
          rwVx += (-0.35 * rwVx + restoreX) * dt + rng.gaussian(0, speed * 0.95) * Math.sqrt(dt);
          rwVy += (-0.35 * rwVy + restoreY) * dt + rng.gaussian(0, speed * 0.95) * Math.sqrt(dt);
          const rwMag = Math.hypot(rwVx, rwVy);
          const maxSpd = speed * 1.6;
          if (rwMag > maxSpd) {
            rwVx = (rwVx / rwMag) * maxSpd;
            rwVy = (rwVy / rwMag) * maxSpd;
          }
          vx = rwVx;
          vy = rwVy;
          x += vx * dt;
          y += vy * dt;
          headingRad = Math.atan2(vy, vx);
          break;
        }
      }

      // Soft reflection inside airspace perimeter so simulated objects stay visible on radar
      if (Math.abs(x) > ARENA_BOUND_KM) {
        x = Math.sign(x) * ARENA_BOUND_KM;
        headingRad = Math.PI - headingRad;
        rwVx = -rwVx;
      }
      if (Math.abs(y) > ARENA_BOUND_KM) {
        y = Math.sign(y) * ARENA_BOUND_KM;
        headingRad = -headingRad;
        rwVy = -rwVy;
      }
      altitude = Math.max(1.2, Math.min(18, altitude + rng.gaussian(0, 0.02)));
    } else {
      vx = Math.cos(headingRad) * speed;
      vy = Math.sin(headingRad) * speed;
    }

    const noiseSigma = Math.max(0.02, config.measurementNoiseKm);
    const observedX = x + rng.gaussian(0, noiseSigma);
    const observedY = y + rng.gaussian(0, noiseSigma);
    const instantSpeed = Math.hypot(vx, vy);

    points.push({
      simulationId,
      objectId,
      stepIndex: step,
      timestampSec: t,
      trueX: Number(x.toFixed(4)),
      trueY: Number(y.toFixed(4)),
      altitudeKm: Number(altitude.toFixed(3)),
      observedX: Number(observedX.toFixed(4)),
      observedY: Number(observedY.toFixed(4)),
      trueVx: Number(vx.toFixed(4)),
      trueVy: Number(vy.toFixed(4)),
      trueHeadingDeg: Number(normalizeDeg(headingRad * RAD_TO_DEG).toFixed(2)),
      speedKmPerSec: Number(instantSpeed.toFixed(4)),
    });
  }

  return points;
}

export interface PresetScenarioDefinition {
  key: string;
  label: string;
  summary: string;
  buildConfig: (seed?: number) => SimulationConfig;
}

export const SIMULATION_PRESETS: PresetScenarioDefinition[] = [
  {
    key: 'zigzag_analysis',
    label: 'Zigzag Movement Scenario',
    summary: 'Alternating lateral maneuver trajectories with controlled stochastic jitter and sensor noise for zigzag recognition.',
    buildConfig: (seed = 4042) => ({
      name: 'Zigzag Trajectory Corridor Alpha',
      description: 'Dedicated synthetic zigzag evaluation corridor testing direction-change frequency and Kalman tracking.',
      presetKey: 'zigzag_analysis',
      durationSec: 60,
      samplingHz: 1,
      measurementNoiseKm: 0.45,
      seed,
      objects: [
        {
          label: 'SIM-001',
          pattern: 'zigzag',
          initialX: -58,
          initialY: -24,
          initialAltitudeKm: 6.4,
          speedKmPerSec: 1.55,
          headingDeg: 24,
          zigzagFrequencyHz: 0.085,
          lateralDisplacementKm: 9.5,
          turnRateDegPerSec: 0,
          measurementNoiseKm: 0.45,
        },
        {
          label: 'SIM-002',
          pattern: 'zigzag',
          initialX: -52,
          initialY: 32,
          initialAltitudeKm: 8.1,
          speedKmPerSec: 1.35,
          headingDeg: -18,
          zigzagFrequencyHz: 0.11,
          lateralDisplacementKm: 7.2,
          turnRateDegPerSec: 0,
          measurementNoiseKm: 0.45,
        },
        {
          label: 'SIM-003',
          pattern: 'straight',
          initialX: -62,
          initialY: 4,
          initialAltitudeKm: 9.5,
          speedKmPerSec: 1.45,
          headingDeg: 8,
          zigzagFrequencyHz: 0.06,
          lateralDisplacementKm: 4,
          turnRateDegPerSec: 0,
          measurementNoiseKm: 0.4,
        },
      ],
    }),
  },
  {
    key: 'straight_corridor',
    label: 'Straight Movement Scenario',
    summary: 'Baseline linear transit tracks with low angular drift for nominal Kalman state validation.',
    buildConfig: (seed = 1011) => ({
      name: 'Nominal Straight Transit Baseline',
      description: 'Linear steady-heading aerial tracks used as baseline reference for anomaly scoring.',
      presetKey: 'straight_corridor',
      durationSec: 50,
      samplingHz: 1,
      measurementNoiseKm: 0.35,
      seed,
      objects: [
        {
          label: 'SIM-101',
          pattern: 'straight',
          initialX: -65,
          initialY: -35,
          initialAltitudeKm: 10.2,
          speedKmPerSec: 1.6,
          headingDeg: 32,
          zigzagFrequencyHz: 0.05,
          lateralDisplacementKm: 3,
          turnRateDegPerSec: 0,
          measurementNoiseKm: 0.35,
        },
        {
          label: 'SIM-102',
          pattern: 'straight',
          initialX: 60,
          initialY: -28,
          initialAltitudeKm: 11.4,
          speedKmPerSec: 1.4,
          headingDeg: 148,
          zigzagFrequencyHz: 0.05,
          lateralDisplacementKm: 3,
          turnRateDegPerSec: 0,
          measurementNoiseKm: 0.35,
        },
      ],
    }),
  },
  {
    key: 'curved_arc',
    label: 'Curved Movement Scenario',
    summary: 'Smooth coordinated turning arcs testing curvature estimation and state-space forecasting.',
    buildConfig: (seed = 2023) => ({
      name: 'Coordinated Curved Sweep Sector',
      description: 'Smooth bank-turn trajectories evaluating curvature extraction and multi-step forecast drift.',
      presetKey: 'curved_arc',
      durationSec: 55,
      samplingHz: 1,
      measurementNoiseKm: 0.4,
      seed,
      objects: [
        {
          label: 'SIM-201',
          pattern: 'curved',
          initialX: -48,
          initialY: -40,
          initialAltitudeKm: 7.8,
          speedKmPerSec: 1.5,
          headingDeg: 40,
          zigzagFrequencyHz: 0.05,
          lateralDisplacementKm: 4,
          turnRateDegPerSec: 2.8,
          measurementNoiseKm: 0.4,
        },
        {
          label: 'SIM-202',
          pattern: 'curved',
          initialX: 46,
          initialY: 36,
          initialAltitudeKm: 9.2,
          speedKmPerSec: 1.35,
          headingDeg: 215,
          zigzagFrequencyHz: 0.05,
          lateralDisplacementKm: 4,
          turnRateDegPerSec: -2.4,
          measurementNoiseKm: 0.4,
        },
      ],
    }),
  },
  {
    key: 'irregular_maneuver',
    label: 'Irregular Movement Scenario',
    summary: 'Stochastic jump-diffusion trajectories with abrupt heading and velocity shifts for anomaly detection.',
    buildConfig: (seed = 3035) => ({
      name: 'Stochastic Irregular Maneuver Study',
      description: 'Poisson-triggered abrupt heading transitions and variable velocity profiles for Isolation Forest scoring.',
      presetKey: 'irregular_maneuver',
      durationSec: 60,
      samplingHz: 1,
      measurementNoiseKm: 0.5,
      seed,
      objects: [
        {
          label: 'SIM-301',
          pattern: 'irregular',
          initialX: -54,
          initialY: 12,
          initialAltitudeKm: 5.6,
          speedKmPerSec: 1.45,
          headingDeg: -8,
          zigzagFrequencyHz: 0.08,
          lateralDisplacementKm: 6,
          turnRateDegPerSec: 0,
          measurementNoiseKm: 0.5,
        },
        {
          label: 'SIM-302',
          pattern: 'irregular',
          initialX: 18,
          initialY: -50,
          initialAltitudeKm: 6.9,
          speedKmPerSec: 1.3,
          headingDeg: 88,
          zigzagFrequencyHz: 0.08,
          lateralDisplacementKm: 6,
          turnRateDegPerSec: 0,
          measurementNoiseKm: 0.5,
        },
      ],
    }),
  },
  {
    key: 'multi_object_tracking',
    label: 'Multi-Object Tracking Scenario',
    summary: 'Five simultaneous crossing trajectories testing GNN data association and concurrent Kalman filtering.',
    buildConfig: (seed = 5058) => ({
      name: 'Multi-Object Crossing Airspace Sector',
      description: 'Five concurrent synthetic tracks crossing central sector bounds with varying kinematics.',
      presetKey: 'multi_object_tracking',
      durationSec: 60,
      samplingHz: 1,
      measurementNoiseKm: 0.5,
      seed,
      objects: [
        {
          label: 'SIM-401',
          pattern: 'straight',
          initialX: -66,
          initialY: -22,
          initialAltitudeKm: 11.0,
          speedKmPerSec: 1.65,
          headingDeg: 18,
          zigzagFrequencyHz: 0.06,
          lateralDisplacementKm: 4,
          turnRateDegPerSec: 0,
          measurementNoiseKm: 0.45,
        },
        {
          label: 'SIM-402',
          pattern: 'curved',
          initialX: 54,
          initialY: -42,
          initialAltitudeKm: 8.4,
          speedKmPerSec: 1.45,
          headingDeg: 135,
          zigzagFrequencyHz: 0.06,
          lateralDisplacementKm: 4,
          turnRateDegPerSec: 2.2,
          measurementNoiseKm: 0.45,
        },
        {
          label: 'SIM-403',
          pattern: 'zigzag',
          initialX: -56,
          initialY: 36,
          initialAltitudeKm: 6.2,
          speedKmPerSec: 1.4,
          headingDeg: -26,
          zigzagFrequencyHz: 0.095,
          lateralDisplacementKm: 8.4,
          turnRateDegPerSec: 0,
          measurementNoiseKm: 0.5,
        },
        {
          label: 'SIM-404',
          pattern: 'irregular',
          initialX: 48,
          initialY: 44,
          initialAltitudeKm: 5.1,
          speedKmPerSec: 1.35,
          headingDeg: 222,
          zigzagFrequencyHz: 0.08,
          lateralDisplacementKm: 6,
          turnRateDegPerSec: 0,
          measurementNoiseKm: 0.5,
        },
        {
          label: 'SIM-405',
          pattern: 'random',
          initialX: -12,
          initialY: -10,
          initialAltitudeKm: 4.5,
          speedKmPerSec: 1.2,
          headingDeg: 65,
          zigzagFrequencyHz: 0.07,
          lateralDisplacementKm: 5,
          turnRateDegPerSec: 0,
          measurementNoiseKm: 0.5,
        },
      ],
    }),
  },
  {
    key: 'mixed_surveillance',
    label: 'Mixed Movement Scenario',
    summary: 'Full 6-object composite benchmark covering Straight, Curved, Zigzag, Irregular, and Random patterns.',
    buildConfig: (seed = 7771) => ({
      name: 'Composite Multi-Pattern Surveillance Benchmark',
      description: 'Six synthetic objects demonstrating all five motion classes simultaneously with real-time ML classification.',
      presetKey: 'mixed_surveillance',
      durationSec: 65,
      samplingHz: 1,
      measurementNoiseKm: 0.45,
      seed,
      objects: [
        {
          label: 'SIM-001',
          pattern: 'straight',
          initialX: -68,
          initialY: -40,
          initialAltitudeKm: 11.8,
          speedKmPerSec: 1.7,
          headingDeg: 28,
          zigzagFrequencyHz: 0.06,
          lateralDisplacementKm: 4,
          turnRateDegPerSec: 0,
          measurementNoiseKm: 0.4,
        },
        {
          label: 'SIM-002',
          pattern: 'curved',
          initialX: 58,
          initialY: -36,
          initialAltitudeKm: 9.1,
          speedKmPerSec: 1.45,
          headingDeg: 142,
          zigzagFrequencyHz: 0.06,
          lateralDisplacementKm: 4,
          turnRateDegPerSec: 2.6,
          measurementNoiseKm: 0.42,
        },
        {
          label: 'SIM-003',
          pattern: 'zigzag',
          initialX: -60,
          initialY: 22,
          initialAltitudeKm: 6.7,
          speedKmPerSec: 1.5,
          headingDeg: -14,
          zigzagFrequencyHz: 0.09,
          lateralDisplacementKm: 9.0,
          turnRateDegPerSec: 0,
          measurementNoiseKm: 0.45,
        },
        {
          label: 'SIM-004',
          pattern: 'zigzag',
          initialX: 54,
          initialY: 34,
          initialAltitudeKm: 7.4,
          speedKmPerSec: 1.38,
          headingDeg: 205,
          zigzagFrequencyHz: 0.105,
          lateralDisplacementKm: 8.2,
          turnRateDegPerSec: 0,
          measurementNoiseKm: 0.45,
        },
        {
          label: 'SIM-005',
          pattern: 'irregular',
          initialX: -20,
          initialY: -55,
          initialAltitudeKm: 5.2,
          speedKmPerSec: 1.3,
          headingDeg: 74,
          zigzagFrequencyHz: 0.07,
          lateralDisplacementKm: 6,
          turnRateDegPerSec: 0,
          measurementNoiseKm: 0.5,
        },
        {
          label: 'SIM-006',
          pattern: 'random',
          initialX: 8,
          initialY: 8,
          initialAltitudeKm: 4.3,
          speedKmPerSec: 1.15,
          headingDeg: 110,
          zigzagFrequencyHz: 0.07,
          lateralDisplacementKm: 5,
          turnRateDegPerSec: 0,
          measurementNoiseKm: 0.5,
        },
      ],
    }),
  },
];

export function buildPresetConfig(presetKey: string, seed?: number): SimulationConfig {
  const found = SIMULATION_PRESETS.find((p) => p.key === presetKey);
  if (!found) {
    return SIMULATION_PRESETS[0].buildConfig(seed);
  }
  return found.buildConfig(seed);
}

export function getPatternColor(pattern: MovementPattern): string {
  switch (pattern) {
    case 'straight':
      return '#20D6B0';
    case 'curved':
      return '#168BFF';
    case 'zigzag':
      return '#22D3EE';
    case 'irregular':
      return '#F59E0B';
    case 'random':
      return '#9470FF';
  }
}
