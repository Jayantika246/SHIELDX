import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type {
  AnomalyEventResult,
  GeneratedReportRecord,
  ModelPerformanceBundle,
  MotionClassificationResult,
  MovementPattern,
  ObjectTrajectoryConfig,
  PredictionComparisonResult,
  SimulatedObjectSummary,
  SimulationConfig,
  SimulationStatus,
  SimulationSummary,
  TrackingStateRecord,
  TrajectoryPointRecord,
} from '../types.ts';

export class ShieldDatabase {
  private db: DatabaseSync;

  constructor(dbFilePath: string) {
    const resolved = path.resolve(dbFilePath);
    fs.mkdirSync(path.dirname(resolved), { recursive: true });
    this.db = new DatabaseSync(resolved);
    this.db.exec('PRAGMA journal_mode = WAL;');
    this.db.exec('PRAGMA foreign_keys = ON;');
    this.initSchema();
  }

  private initSchema(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS simulations (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        description TEXT NOT NULL,
        preset_key TEXT,
        status TEXT NOT NULL,
        duration_sec REAL NOT NULL,
        sampling_hz REAL NOT NULL,
        measurement_noise_km REAL NOT NULL,
        seed INTEGER NOT NULL,
        total_steps INTEGER NOT NULL,
        current_step INTEGER NOT NULL DEFAULT 0,
        playback_speed REAL NOT NULL DEFAULT 1.0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS simulated_objects (
        id TEXT PRIMARY KEY,
        simulation_id TEXT NOT NULL REFERENCES simulations(id) ON DELETE CASCADE,
        callsign TEXT NOT NULL,
        true_pattern TEXT NOT NULL,
        initial_x REAL NOT NULL,
        initial_y REAL NOT NULL,
        altitude_km REAL NOT NULL,
        config_json TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS trajectory_points (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        simulation_id TEXT NOT NULL REFERENCES simulations(id) ON DELETE CASCADE,
        object_id TEXT NOT NULL REFERENCES simulated_objects(id) ON DELETE CASCADE,
        step_index INTEGER NOT NULL,
        timestamp_sec REAL NOT NULL,
        true_x REAL NOT NULL,
        true_y REAL NOT NULL,
        altitude_km REAL NOT NULL,
        observed_x REAL NOT NULL,
        observed_y REAL NOT NULL,
        true_vx REAL NOT NULL,
        true_vy REAL NOT NULL,
        true_heading_deg REAL NOT NULL,
        speed_km_per_sec REAL NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_traj_sim_obj_step
        ON trajectory_points (simulation_id, object_id, step_index);

      CREATE TABLE IF NOT EXISTS tracking_states (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        simulation_id TEXT NOT NULL REFERENCES simulations(id) ON DELETE CASCADE,
        object_id TEXT NOT NULL REFERENCES simulated_objects(id) ON DELETE CASCADE,
        step_index INTEGER NOT NULL,
        timestamp_sec REAL NOT NULL,
        est_x REAL NOT NULL,
        est_y REAL NOT NULL,
        est_vx REAL NOT NULL,
        est_vy REAL NOT NULL,
        est_heading_deg REAL NOT NULL,
        est_speed_km_per_sec REAL NOT NULL,
        position_uncertainty_km REAL NOT NULL,
        innovation_km REAL NOT NULL,
        tracking_confidence REAL NOT NULL,
        track_status TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_track_sim_obj_step
        ON tracking_states (simulation_id, object_id, step_index);

      CREATE TABLE IF NOT EXISTS motion_classifications (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        simulation_id TEXT NOT NULL REFERENCES simulations(id) ON DELETE CASCADE,
        object_id TEXT NOT NULL REFERENCES simulated_objects(id) ON DELETE CASCADE,
        predicted_class TEXT NOT NULL,
        confidence REAL NOT NULL,
        probabilities_json TEXT NOT NULL,
        features_json TEXT NOT NULL,
        latency_ms REAL NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS anomaly_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        simulation_id TEXT NOT NULL REFERENCES simulations(id) ON DELETE CASCADE,
        object_id TEXT NOT NULL REFERENCES simulated_objects(id) ON DELETE CASCADE,
        step_index INTEGER NOT NULL,
        timestamp_sec REAL NOT NULL,
        anomaly_score REAL NOT NULL,
        is_anomalous INTEGER NOT NULL,
        severity TEXT NOT NULL,
        summary TEXT NOT NULL,
        contributing_features_json TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS prediction_results (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        simulation_id TEXT NOT NULL REFERENCES simulations(id) ON DELETE CASCADE,
        object_id TEXT NOT NULL REFERENCES simulated_objects(id) ON DELETE CASCADE,
        base_step_index INTEGER NOT NULL,
        horizon_steps INTEGER NOT NULL,
        kalman_forecast_json TEXT NOT NULL,
        ml_forecast_json TEXT NOT NULL,
        actual_future_json TEXT NOT NULL,
        kalman_mae_km REAL,
        kalman_rmse_km REAL,
        ml_mae_km REAL,
        ml_rmse_km REAL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS model_metrics (
        model_key TEXT PRIMARY KEY,
        metrics_json TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS generated_reports (
        id TEXT PRIMARY KEY,
        simulation_id TEXT NOT NULL REFERENCES simulations(id) ON DELETE CASCADE,
        simulation_name TEXT NOT NULL,
        title TEXT NOT NULL,
        format TEXT NOT NULL,
        summary_json TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
    `);
  }

  getDatabaseStats(): {
    simulations: number;
    objects: number;
    trajectoryPoints: number;
    anomalies: number;
    reports: number;
  } {
    const count = (table: string) => {
      const row = this.db.prepare(`SELECT COUNT(*) as c FROM ${table}`).get() as { c: number };
      return Number(row?.c ?? 0);
    };
    return {
      simulations: count('simulations'),
      objects: count('simulated_objects'),
      trajectoryPoints: count('trajectory_points'),
      anomalies: count('anomaly_events'),
      reports: count('generated_reports'),
    };
  }

  clearAllSimulationData(): void {
    this.db.exec(`
      DELETE FROM generated_reports;
      DELETE FROM prediction_results;
      DELETE FROM anomaly_events;
      DELETE FROM motion_classifications;
      DELETE FROM tracking_states;
      DELETE FROM trajectory_points;
      DELETE FROM simulated_objects;
      DELETE FROM simulations;
    `);
  }

  createSimulationRecord(
    id: string,
    cfg: SimulationConfig,
    totalSteps: number,
    status: SimulationStatus = 'idle',
    currentStep = 0,
  ): SimulationSummary {
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO simulations
          (id, name, description, preset_key, status, duration_sec, sampling_hz, measurement_noise_km, seed, total_steps, current_step, playback_speed, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1.0, ?, ?)`,
      )
      .run(
        id,
        cfg.name,
        cfg.description,
        cfg.presetKey ?? null,
        status,
        cfg.durationSec,
        cfg.samplingHz,
        cfg.measurementNoiseKm,
        cfg.seed,
        totalSteps,
        currentStep,
        now,
        now,
      );

    return {
      id,
      name: cfg.name,
      description: cfg.description,
      presetKey: cfg.presetKey ?? null,
      status,
      durationSec: cfg.durationSec,
      samplingHz: cfg.samplingHz,
      measurementNoiseKm: cfg.measurementNoiseKm,
      seed: cfg.seed,
      totalSteps,
      currentStep,
      playbackSpeed: 1.0,
      objectCount: cfg.objects.length,
      createdAt: now,
      updatedAt: now,
    };
  }

  insertSimulatedObject(id: string, simulationId: string, objCfg: ObjectTrajectoryConfig): void {
    this.db
      .prepare(
        `INSERT INTO simulated_objects (id, simulation_id, callsign, true_pattern, initial_x, initial_y, altitude_km, config_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        simulationId,
        objCfg.label,
        objCfg.pattern,
        objCfg.initialX,
        objCfg.initialY,
        objCfg.initialAltitudeKm,
        JSON.stringify(objCfg),
      );
  }

  insertTrajectoryPoints(points: TrajectoryPointRecord[]): void {
    const stmt = this.db.prepare(
      `INSERT INTO trajectory_points
        (simulation_id, object_id, step_index, timestamp_sec, true_x, true_y, altitude_km, observed_x, observed_y, true_vx, true_vy, true_heading_deg, speed_km_per_sec)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    this.db.exec('BEGIN');
    try {
      for (const p of points) {
        stmt.run(
          p.simulationId,
          p.objectId,
          p.stepIndex,
          p.timestampSec,
          p.trueX,
          p.trueY,
          p.altitudeKm,
          p.observedX,
          p.observedY,
          p.trueVx,
          p.trueVy,
          p.trueHeadingDeg,
          p.speedKmPerSec,
        );
      }
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  insertTrackingStates(states: TrackingStateRecord[]): void {
    const stmt = this.db.prepare(
      `INSERT INTO tracking_states
        (simulation_id, object_id, step_index, timestamp_sec, est_x, est_y, est_vx, est_vy, est_heading_deg, est_speed_km_per_sec, position_uncertainty_km, innovation_km, tracking_confidence, track_status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    this.db.exec('BEGIN');
    try {
      for (const s of states) {
        stmt.run(
          s.simulationId,
          s.objectId,
          s.stepIndex,
          s.timestampSec,
          s.estX,
          s.estY,
          s.estVx,
          s.estVy,
          s.estHeadingDeg,
          s.estSpeedKmPerSec,
          s.positionUncertaintyKm,
          s.innovationKm,
          s.trackingConfidence,
          s.trackStatus,
        );
      }
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  upsertMotionClassification(rec: MotionClassificationResult): void {
    this.db
      .prepare('DELETE FROM motion_classifications WHERE simulation_id = ? AND object_id = ?')
      .run(rec.simulationId, rec.objectId);
    this.db
      .prepare(
        `INSERT INTO motion_classifications
          (simulation_id, object_id, predicted_class, confidence, probabilities_json, features_json, latency_ms, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        rec.simulationId,
        rec.objectId,
        rec.predictedClass,
        rec.confidence,
        JSON.stringify(rec.classProbabilities),
        JSON.stringify(rec.features),
        rec.latencyMs,
        rec.createdAt,
      );
  }

  insertAnomalyEvent(ev: AnomalyEventResult): void {
    this.db
      .prepare(
        `INSERT INTO anomaly_events
          (simulation_id, object_id, step_index, timestamp_sec, anomaly_score, is_anomalous, severity, summary, contributing_features_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        ev.simulationId,
        ev.objectId,
        ev.stepIndex,
        ev.timestampSec,
        ev.anomalyScore,
        ev.isAnomalous ? 1 : 0,
        ev.severity,
        ev.summary,
        JSON.stringify(ev.contributingFeatures),
        ev.createdAt,
      );
  }

  clearSimulationAnomalies(simulationId: string): void {
    this.db.prepare('DELETE FROM anomaly_events WHERE simulation_id = ?').run(simulationId);
  }

  insertPredictionResult(pred: PredictionComparisonResult): void {
    this.db
      .prepare('DELETE FROM prediction_results WHERE simulation_id = ? AND object_id = ?')
      .run(pred.simulationId, pred.objectId);
    this.db
      .prepare(
        `INSERT INTO prediction_results
          (simulation_id, object_id, base_step_index, horizon_steps, kalman_forecast_json, ml_forecast_json, actual_future_json, kalman_mae_km, kalman_rmse_km, ml_mae_km, ml_rmse_km, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        pred.simulationId,
        pred.objectId,
        pred.baseStepIndex,
        pred.horizonSteps,
        JSON.stringify(pred.kalmanForecast),
        JSON.stringify(pred.mlForecast),
        JSON.stringify(pred.actualFuture),
        pred.kalmanMaeKm,
        pred.kalmanRmseKm,
        pred.mlMaeKm,
        pred.mlRmseKm,
        pred.createdAt,
      );
  }

  updateSimulationPlayback(
    id: string,
    updates: { status?: SimulationStatus; currentStep?: number; playbackSpeed?: number },
  ): void {
    const existing = this.getSimulationById(id);
    if (!existing) return;
    const now = new Date().toISOString();
    this.db
      .prepare(
        `UPDATE simulations
         SET status = ?, current_step = ?, playback_speed = ?, updated_at = ?
         WHERE id = ?`,
      )
      .run(
        updates.status ?? existing.status,
        updates.currentStep ?? existing.currentStep,
        updates.playbackSpeed ?? existing.playbackSpeed,
        now,
        id,
      );
  }

  listSimulations(): SimulationSummary[] {
    const rows = this.db
      .prepare(
        `SELECT s.*, (SELECT COUNT(*) FROM simulated_objects o WHERE o.simulation_id = s.id) as object_count
         FROM simulations s
         ORDER BY s.created_at DESC`,
      )
      .all() as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      name: String(r.name),
      description: String(r.description),
      presetKey: r.preset_key ? String(r.preset_key) : null,
      status: String(r.status) as SimulationStatus,
      durationSec: Number(r.duration_sec),
      samplingHz: Number(r.sampling_hz),
      measurementNoiseKm: Number(r.measurement_noise_km),
      seed: Number(r.seed),
      totalSteps: Number(r.total_steps),
      currentStep: Number(r.current_step),
      playbackSpeed: Number(r.playback_speed),
      objectCount: Number(r.object_count ?? 0),
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    }));
  }

  getSimulationById(id: string): SimulationSummary | null {
    const r = this.db
      .prepare(
        `SELECT s.*, (SELECT COUNT(*) FROM simulated_objects o WHERE o.simulation_id = s.id) as object_count
         FROM simulations s
         WHERE s.id = ?`,
      )
      .get(id) as Record<string, unknown> | undefined;
    if (!r) return null;
    return {
      id: String(r.id),
      name: String(r.name),
      description: String(r.description),
      presetKey: r.preset_key ? String(r.preset_key) : null,
      status: String(r.status) as SimulationStatus,
      durationSec: Number(r.duration_sec),
      samplingHz: Number(r.sampling_hz),
      measurementNoiseKm: Number(r.measurement_noise_km),
      seed: Number(r.seed),
      totalSteps: Number(r.total_steps),
      currentStep: Number(r.current_step),
      playbackSpeed: Number(r.playback_speed),
      objectCount: Number(r.object_count ?? 0),
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    };
  }

  listObjectsForSimulation(simulationId?: string): SimulatedObjectSummary[] {
    const rows = simulationId
      ? (this.db
          .prepare('SELECT * FROM simulated_objects WHERE simulation_id = ? ORDER BY callsign ASC')
          .all(simulationId) as Array<Record<string, unknown>>)
      : (this.db
          .prepare('SELECT * FROM simulated_objects ORDER BY simulation_id DESC, callsign ASC')
          .all() as Array<Record<string, unknown>>);

    return rows.map((r) => {
      const objId = String(r.id);
      const simId = String(r.simulation_id);
      const sim = this.getSimulationById(simId);
      const stepCutoff = sim ? Math.max(0, sim.currentStep) : 999999;

      const latestPtRow = this.db
        .prepare(
          `SELECT * FROM trajectory_points
           WHERE object_id = ? AND step_index <= ?
           ORDER BY step_index DESC LIMIT 1`,
        )
        .get(objId, stepCutoff) as Record<string, unknown> | undefined;

      const latestTrkRow = this.db
        .prepare(
          `SELECT * FROM tracking_states
           WHERE object_id = ? AND step_index <= ?
           ORDER BY step_index DESC LIMIT 1`,
        )
        .get(objId, stepCutoff) as Record<string, unknown> | undefined;

      const clsRow = this.db
        .prepare('SELECT * FROM motion_classifications WHERE object_id = ? ORDER BY id DESC LIMIT 1')
        .get(objId) as Record<string, unknown> | undefined;

      const anomRow = this.db
        .prepare('SELECT * FROM anomaly_events WHERE object_id = ? ORDER BY anomaly_score DESC, id DESC LIMIT 1')
        .get(objId) as Record<string, unknown> | undefined;

      return {
        id: objId,
        simulationId: simId,
        callsign: String(r.callsign),
        truePattern: String(r.true_pattern) as MovementPattern,
        initialX: Number(r.initial_x),
        initialY: Number(r.initial_y),
        altitudeKm: Number(r.altitude_km),
        config: JSON.parse(String(r.config_json)) as ObjectTrajectoryConfig,
        latestPoint: latestPtRow ? this.mapTrajectoryPoint(latestPtRow) : undefined,
        latestTracking: latestTrkRow ? this.mapTrackingState(latestTrkRow) : undefined,
        classification: clsRow ? this.mapClassification(clsRow) : undefined,
        latestAnomaly: anomRow ? this.mapAnomaly(anomRow) : undefined,
      };
    });
  }

  getObjectById(objectId: string): SimulatedObjectSummary | null {
    const r = this.db
      .prepare('SELECT * FROM simulated_objects WHERE id = ?')
      .get(objectId) as Record<string, unknown> | undefined;
    if (!r) return null;
    const all = this.listObjectsForSimulation(String(r.simulation_id));
    return all.find((o) => o.id === objectId) ?? null;
  }

  getTrajectoryPoints(simulationId: string, objectId?: string, maxStep?: number): TrajectoryPointRecord[] {
    let sql = 'SELECT * FROM trajectory_points WHERE simulation_id = ?';
    const params: Array<string | number> = [simulationId];
    if (objectId) {
      sql += ' AND object_id = ?';
      params.push(objectId);
    }
    if (maxStep !== undefined) {
      sql += ' AND step_index <= ?';
      params.push(maxStep);
    }
    sql += ' ORDER BY object_id ASC, step_index ASC';
    const rows = this.db.prepare(sql).all(...params) as Array<Record<string, unknown>>;
    return rows.map((r) => this.mapTrajectoryPoint(r));
  }

  getTrackingStates(simulationId: string, objectId?: string, maxStep?: number): TrackingStateRecord[] {
    let sql = 'SELECT * FROM tracking_states WHERE simulation_id = ?';
    const params: Array<string | number> = [simulationId];
    if (objectId) {
      sql += ' AND object_id = ?';
      params.push(objectId);
    }
    if (maxStep !== undefined) {
      sql += ' AND step_index <= ?';
      params.push(maxStep);
    }
    sql += ' ORDER BY object_id ASC, step_index ASC';
    const rows = this.db.prepare(sql).all(...params) as Array<Record<string, unknown>>;
    return rows.map((r) => this.mapTrackingState(r));
  }

  listClassifications(simulationId?: string): MotionClassificationResult[] {
    const rows = simulationId
      ? (this.db
          .prepare('SELECT * FROM motion_classifications WHERE simulation_id = ? ORDER BY id DESC')
          .all(simulationId) as Array<Record<string, unknown>>)
      : (this.db
          .prepare('SELECT * FROM motion_classifications ORDER BY id DESC')
          .all() as Array<Record<string, unknown>>);
    return rows.map((r) => this.mapClassification(r));
  }

  listAnomalies(simulationId?: string, limit = 100): AnomalyEventResult[] {
    const rows = simulationId
      ? (this.db
          .prepare('SELECT * FROM anomaly_events WHERE simulation_id = ? ORDER BY anomaly_score DESC, id DESC LIMIT ?')
          .all(simulationId, limit) as Array<Record<string, unknown>>)
      : (this.db
          .prepare('SELECT * FROM anomaly_events ORDER BY id DESC LIMIT ?')
          .all(limit) as Array<Record<string, unknown>>);
    return rows.map((r) => this.mapAnomaly(r));
  }

  getPredictionForObject(objectId: string): PredictionComparisonResult | null {
    const r = this.db
      .prepare('SELECT * FROM prediction_results WHERE object_id = ? ORDER BY id DESC LIMIT 1')
      .get(objectId) as Record<string, unknown> | undefined;
    if (!r) return null;
    return {
      id: Number(r.id),
      simulationId: String(r.simulation_id),
      objectId: String(r.object_id),
      baseStepIndex: Number(r.base_step_index),
      horizonSteps: Number(r.horizon_steps),
      kalmanForecast: JSON.parse(String(r.kalman_forecast_json)),
      mlForecast: JSON.parse(String(r.ml_forecast_json)),
      actualFuture: JSON.parse(String(r.actual_future_json)),
      kalmanMaeKm: r.kalman_mae_km !== null ? Number(r.kalman_mae_km) : null,
      kalmanRmseKm: r.kalman_rmse_km !== null ? Number(r.kalman_rmse_km) : null,
      mlMaeKm: r.ml_mae_km !== null ? Number(r.ml_mae_km) : null,
      mlRmseKm: r.ml_rmse_km !== null ? Number(r.ml_rmse_km) : null,
      createdAt: String(r.created_at),
    };
  }

  listPredictionsForSimulation(simulationId: string): PredictionComparisonResult[] {
    const rows = this.db
      .prepare('SELECT * FROM prediction_results WHERE simulation_id = ? ORDER BY id ASC')
      .all(simulationId) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: Number(r.id),
      simulationId: String(r.simulation_id),
      objectId: String(r.object_id),
      baseStepIndex: Number(r.base_step_index),
      horizonSteps: Number(r.horizon_steps),
      kalmanForecast: JSON.parse(String(r.kalman_forecast_json)),
      mlForecast: JSON.parse(String(r.ml_forecast_json)),
      actualFuture: JSON.parse(String(r.actual_future_json)),
      kalmanMaeKm: r.kalman_mae_km !== null ? Number(r.kalman_mae_km) : null,
      kalmanRmseKm: r.kalman_rmse_km !== null ? Number(r.kalman_rmse_km) : null,
      mlMaeKm: r.ml_mae_km !== null ? Number(r.ml_mae_km) : null,
      mlRmseKm: r.ml_rmse_km !== null ? Number(r.ml_rmse_km) : null,
      createdAt: String(r.created_at),
    }));
  }

  saveModelMetrics(bundle: ModelPerformanceBundle): void {
    const now = new Date().toISOString();
    const upsert = this.db.prepare(
      `INSERT INTO model_metrics (model_key, metrics_json, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT(model_key) DO UPDATE SET metrics_json = excluded.metrics_json, updated_at = excluded.updated_at`,
    );
    upsert.run('classifier', JSON.stringify(bundle.classifier), now);
    upsert.run('anomaly_detector', JSON.stringify(bundle.anomalyDetector), now);
    upsert.run('predictor', JSON.stringify(bundle.predictor), now);
  }

  insertReport(rec: GeneratedReportRecord): void {
    this.db
      .prepare(
        `INSERT INTO generated_reports (id, simulation_id, simulation_name, title, format, summary_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(rec.id, rec.simulationId, rec.simulationName, rec.title, rec.format, rec.summaryJson, rec.createdAt);
  }

  listReports(): GeneratedReportRecord[] {
    const rows = this.db
      .prepare('SELECT * FROM generated_reports ORDER BY created_at DESC LIMIT 50')
      .all() as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      simulationId: String(r.simulation_id),
      simulationName: String(r.simulation_name),
      title: String(r.title),
      format: String(r.format) as 'csv' | 'pdf' | 'json',
      summaryJson: String(r.summary_json),
      createdAt: String(r.created_at),
    }));
  }

  getReportById(id: string): GeneratedReportRecord | null {
    const r = this.db
      .prepare('SELECT * FROM generated_reports WHERE id = ?')
      .get(id) as Record<string, unknown> | undefined;
    if (!r) return null;
    return {
      id: String(r.id),
      simulationId: String(r.simulation_id),
      simulationName: String(r.simulation_name),
      title: String(r.title),
      format: String(r.format) as 'csv' | 'pdf' | 'json',
      summaryJson: String(r.summary_json),
      createdAt: String(r.created_at),
    };
  }

  private mapTrajectoryPoint(r: Record<string, unknown>): TrajectoryPointRecord {
    return {
      id: Number(r.id),
      simulationId: String(r.simulation_id),
      objectId: String(r.object_id),
      stepIndex: Number(r.step_index),
      timestampSec: Number(r.timestamp_sec),
      trueX: Number(r.true_x),
      trueY: Number(r.true_y),
      altitudeKm: Number(r.altitude_km),
      observedX: Number(r.observed_x),
      observedY: Number(r.observed_y),
      trueVx: Number(r.true_vx),
      trueVy: Number(r.true_vy),
      trueHeadingDeg: Number(r.true_heading_deg),
      speedKmPerSec: Number(r.speed_km_per_sec),
    };
  }

  private mapTrackingState(r: Record<string, unknown>): TrackingStateRecord {
    return {
      id: Number(r.id),
      simulationId: String(r.simulation_id),
      objectId: String(r.object_id),
      stepIndex: Number(r.step_index),
      timestampSec: Number(r.timestamp_sec),
      estX: Number(r.est_x),
      estY: Number(r.est_y),
      estVx: Number(r.est_vx),
      estVy: Number(r.est_vy),
      estHeadingDeg: Number(r.est_heading_deg),
      estSpeedKmPerSec: Number(r.est_speed_km_per_sec),
      positionUncertaintyKm: Number(r.position_uncertainty_km),
      innovationKm: Number(r.innovation_km),
      trackingConfidence: Number(r.tracking_confidence),
      trackStatus: String(r.track_status) as 'acquired' | 'coasting' | 'tentative',
    };
  }

  private mapClassification(r: Record<string, unknown>): MotionClassificationResult {
    return {
      id: Number(r.id),
      simulationId: String(r.simulation_id),
      objectId: String(r.object_id),
      predictedClass: String(r.predicted_class) as MovementPattern,
      confidence: Number(r.confidence),
      classProbabilities: JSON.parse(String(r.probabilities_json)),
      features: JSON.parse(String(r.features_json)),
      latencyMs: Number(r.latency_ms),
      createdAt: String(r.created_at),
    };
  }

  private mapAnomaly(r: Record<string, unknown>): AnomalyEventResult {
    return {
      id: Number(r.id),
      simulationId: String(r.simulation_id),
      objectId: String(r.object_id),
      stepIndex: Number(r.step_index),
      timestampSec: Number(r.timestamp_sec),
      anomalyScore: Number(r.anomaly_score),
      isAnomalous: Number(r.is_anomalous) === 1,
      severity: String(r.severity) as 'normal' | 'warning' | 'critical',
      summary: String(r.summary),
      contributingFeatures: JSON.parse(String(r.contributing_features_json)),
      createdAt: String(r.created_at),
    };
  }
}
