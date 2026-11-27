import crypto from 'node:crypto';
import express from 'express';
import { extractMotionFeatures, featuresToVector } from '../ml/motionFeatures.ts';
import { buildPresetConfig, SIMULATION_PRESETS } from '../ml/trajectoryGenerator.ts';
import type { GeminiIntelligenceService } from '../services/geminiService.ts';
import {
  buildCsvReport,
  buildPdfReportBuffer,
  createReportMetadata,
} from '../services/reportService.ts';
import type { SimulationService } from '../services/simulationService.ts';
import type { MovementPattern, ObjectTrajectoryConfig, SimulationConfig } from '../types.ts';

const VALID_PATTERNS = new Set<MovementPattern>(['straight', 'curved', 'zigzag', 'irregular', 'random']);

function isFiniteNum(v: unknown, min: number, max: number): v is number {
  return typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;
}

export function createApiRouter(
  simService: SimulationService,
  geminiService: GeminiIntelligenceService,
): express.Router {
  const router = express.Router();

  router.get('/health', (_req, res) => {
    const status = simService.getSystemStatus();
    res.json({
      status: 'ok',
      service: 'shield-x-api',
      timestamp: new Date().toISOString(),
      ...status,
      geminiConfigured: geminiService.isConfigured(),
    });
  });

  router.get('/system/status', (_req, res) => {
    const status = simService.getSystemStatus();
    const dbStats = simService.db.getDatabaseStats();
    res.json({
      ...status,
      geminiConfigured: geminiService.isConfigured(),
      anomalyThreshold: simService.anomalyDetector.getThreshold(),
      dbStats,
    });
  });

  router.post('/system/reset-demo', (_req, res) => {
    const sims = simService.resetDemoData();
    res.json({ ok: true, simulations: sims });
  });

  router.post('/system/retrain', (_req, res) => {
    const bundle = simService.retrainAllModels();
    res.json({ ok: true, performance: bundle });
  });

  router.post('/system/settings', (req, res) => {
    const { anomalyThreshold } = req.body ?? {};
    if (!isFiniteNum(anomalyThreshold, 0.45, 0.85)) {
      res.status(400).json({ error: 'anomalyThreshold must be a number between 0.45 and 0.85.' });
      return;
    }
    simService.anomalyDetector.setThreshold(anomalyThreshold);
    res.json({ ok: true, anomalyThreshold: simService.anomalyDetector.getThreshold() });
  });

  router.get('/presets', (_req, res) => {
    res.json(
      SIMULATION_PRESETS.map((p) => ({
        key: p.key,
        label: p.label,
        summary: p.summary,
        sampleConfig: p.buildConfig(),
      })),
    );
  });

  router.get('/simulations', (_req, res) => {
    res.json(simService.db.listSimulations());
  });

  router.post('/simulations', (req, res) => {
    try {
      const body = req.body ?? {};
      let config: SimulationConfig;

      if (typeof body.presetKey === 'string' && !Array.isArray(body.objects)) {
        const seed = isFiniteNum(body.seed, 1, 9999999) ? body.seed : Math.floor(Math.random() * 90000) + 1000;
        config = buildPresetConfig(body.presetKey, seed);
        if (typeof body.name === 'string' && body.name.trim()) {
          config.name = body.name.trim().slice(0, 120);
        }
      } else {
        const name = typeof body.name === 'string' && body.name.trim() ? body.name.trim().slice(0, 120) : 'Custom Simulation';
        const description =
          typeof body.description === 'string' && body.description.trim()
            ? body.description.trim().slice(0, 300)
            : 'User-configured synthetic trajectory evaluation scenario.';
        const durationSec = isFiniteNum(body.durationSec, 10, 240) ? body.durationSec : 55;
        const samplingHz = isFiniteNum(body.samplingHz, 0.5, 5) ? body.samplingHz : 1;
        const measurementNoiseKm = isFiniteNum(body.measurementNoiseKm, 0.05, 3) ? body.measurementNoiseKm : 0.45;
        const seed = isFiniteNum(body.seed, 1, 9999999) ? Math.floor(body.seed) : 4242;

        if (!Array.isArray(body.objects) || body.objects.length === 0 || body.objects.length > 12) {
          res.status(400).json({ error: 'objects must be an array of 1 to 12 trajectory configurations.' });
          return;
        }

        const objects: ObjectTrajectoryConfig[] = body.objects.map((o: Record<string, unknown>, idx: number) => {
          const pattern = typeof o.pattern === 'string' && VALID_PATTERNS.has(o.pattern as MovementPattern)
            ? (o.pattern as MovementPattern)
            : 'zigzag';
          return {
            label: typeof o.label === 'string' && o.label.trim() ? o.label.trim().slice(0, 24) : `SIM-${String(idx + 1).padStart(3, '0')}`,
            pattern,
            initialX: isFiniteNum(o.initialX, -90, 90) ? o.initialX : -50 + idx * 18,
            initialY: isFiniteNum(o.initialY, -90, 90) ? o.initialY : -20 + idx * 14,
            initialAltitudeKm: isFiniteNum(o.initialAltitudeKm, 1, 20) ? o.initialAltitudeKm : 7.5,
            speedKmPerSec: isFiniteNum(o.speedKmPerSec, 0.2, 4) ? o.speedKmPerSec : 1.45,
            headingDeg: isFiniteNum(o.headingDeg, -360, 360) ? o.headingDeg : 20,
            zigzagFrequencyHz: isFiniteNum(o.zigzagFrequencyHz, 0.02, 0.35) ? o.zigzagFrequencyHz : 0.09,
            lateralDisplacementKm: isFiniteNum(o.lateralDisplacementKm, 1, 25) ? o.lateralDisplacementKm : 8.5,
            turnRateDegPerSec: isFiniteNum(o.turnRateDegPerSec, -15, 15) ? o.turnRateDegPerSec : 2.5,
            measurementNoiseKm: isFiniteNum(o.measurementNoiseKm, 0.05, 3) ? o.measurementNoiseKm : measurementNoiseKm,
          };
        });

        config = {
          name,
          description,
          presetKey: typeof body.presetKey === 'string' ? body.presetKey : undefined,
          durationSec,
          samplingHz,
          measurementNoiseKm,
          seed,
          objects,
        };
      }

      const initialStep = body.startAtStepZero === true ? 8 : undefined;
      const created = simService.createAndAnalyzeSimulation(config, initialStep);
      res.status(201).json(created);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to create simulation.' });
    }
  });

  router.get('/simulations/:id', (req, res) => {
    const sim = simService.db.getSimulationById(req.params.id);
    if (!sim) {
      res.status(404).json({ error: 'Simulation not found.' });
      return;
    }
    const objects = simService.db.listObjectsForSimulation(sim.id);
    const anomalies = simService.db.listAnomalies(sim.id, 60);
    const predictions = simService.db.listPredictionsForSimulation(sim.id);
    res.json({ simulation: sim, objects, anomalies, predictions });
  });

  router.post('/simulations/:id/run', (req, res) => {
    const speed = isFiniteNum(req.body?.speed, 0.25, 8) ? req.body.speed : undefined;
    const sim = simService.startSimulationPlayback(req.params.id, speed);
    if (!sim) {
      res.status(404).json({ error: 'Simulation not found.' });
      return;
    }
    res.json(sim);
  });

  router.post('/simulations/:id/pause', (req, res) => {
    const sim = simService.pauseSimulationPlayback(req.params.id);
    if (!sim) {
      res.status(404).json({ error: 'Simulation not found.' });
      return;
    }
    res.json(sim);
  });

  router.post('/simulations/:id/reset', (req, res) => {
    const sim = simService.resetSimulationPlayback(req.params.id);
    if (!sim) {
      res.status(404).json({ error: 'Simulation not found.' });
      return;
    }
    res.json(sim);
  });

  router.post('/simulations/:id/step', (req, res) => {
    const step = req.body?.step;
    if (typeof step !== 'number' || !Number.isFinite(step)) {
      res.status(400).json({ error: 'step must be a finite number.' });
      return;
    }
    const sim = simService.seekSimulationStep(req.params.id, step);
    if (!sim) {
      res.status(404).json({ error: 'Simulation not found.' });
      return;
    }
    res.json(sim);
  });

  router.get('/simulations/:id/trajectory', (req, res) => {
    const sim = simService.db.getSimulationById(req.params.id);
    if (!sim) {
      res.status(404).json({ error: 'Simulation not found.' });
      return;
    }
    const showAll = req.query.full === 'true';
    const maxStep = showAll ? undefined : sim.currentStep;
    const objectId = typeof req.query.objectId === 'string' ? req.query.objectId : undefined;

    const objects = simService.db.listObjectsForSimulation(sim.id);
    const points = simService.db.getTrajectoryPoints(sim.id, objectId, maxStep);
    const tracking = simService.db.getTrackingStates(sim.id, objectId, maxStep);
    const predictions = simService.db.listPredictionsForSimulation(sim.id);
    const anomalies = simService.db.listAnomalies(sim.id, 60);

    res.json({
      simulation: sim,
      objects,
      points,
      tracking,
      predictions,
      anomalies,
    });
  });

  router.get('/objects', (req, res) => {
    const simId = typeof req.query.simulationId === 'string' ? req.query.simulationId : undefined;
    res.json(simService.db.listObjectsForSimulation(simId));
  });

  router.get('/objects/:id/history', (req, res) => {
    const obj = simService.db.getObjectById(req.params.id);
    if (!obj) {
      res.status(404).json({ error: 'Simulated object not found.' });
      return;
    }
    const points = simService.db.getTrajectoryPoints(obj.simulationId, obj.id);
    const tracking = simService.db.getTrackingStates(obj.simulationId, obj.id);
    const prediction = simService.db.getPredictionForObject(obj.id);
    const anomalies = simService.db
      .listAnomalies(obj.simulationId, 100)
      .filter((a) => a.objectId === obj.id);

    res.json({
      object: obj,
      points,
      tracking,
      prediction,
      anomalies,
    });
  });

  router.post('/analysis/motion', (req, res) => {
    const { objectId, points } = req.body ?? {};
    let seq: Array<{ x: number; y: number; t: number }> = [];

    if (typeof objectId === 'string') {
      const obj = simService.db.getObjectById(objectId);
      if (!obj) {
        res.status(404).json({ error: 'Object not found.' });
        return;
      }
      const trk = simService.db.getTrackingStates(obj.simulationId, obj.id);
      seq = trk.map((s) => ({ x: s.estX, y: s.estY, t: s.timestampSec }));
    } else if (Array.isArray(points) && points.length >= 6) {
      seq = points.map((p: Record<string, unknown>, idx: number) => ({
        x: Number(p.x ?? 0),
        y: Number(p.y ?? 0),
        t: Number(p.t ?? idx),
      }));
    } else {
      res.status(400).json({ error: 'Provide either a valid objectId or an array of at least 6 {x, y, t} points.' });
      return;
    }

    const t0 = performance.now();
    const features = extractMotionFeatures(seq);
    const prediction = simService.classifier.predictVector(featuresToVector(features));
    const latencyMs = Number((performance.now() - t0).toFixed(2));

    res.json({
      ...prediction,
      features,
      latencyMs,
    });
  });

  router.post('/analysis/prediction', (req, res) => {
    const { objectId, baseStepIndex, horizonSteps } = req.body ?? {};
    if (typeof objectId !== 'string') {
      res.status(400).json({ error: 'objectId is required.' });
      return;
    }
    const horizon = isFiniteNum(horizonSteps, 3, 15) ? Math.round(horizonSteps) : 10;
    const baseStep = isFiniteNum(baseStepIndex, 6, 1000) ? Math.round(baseStepIndex) : undefined;

    const result = simService.computePrediction(objectId, baseStep, horizon);
    if (!result) {
      res.status(404).json({ error: 'Object or sufficient trajectory history not found.' });
      return;
    }
    res.json(result);
  });

  router.post('/analysis/anomaly', (req, res) => {
    const { objectId, points } = req.body ?? {};
    let seq: Array<{ x: number; y: number; t: number }> = [];

    if (typeof objectId === 'string') {
      const obj = simService.db.getObjectById(objectId);
      if (!obj) {
        res.status(404).json({ error: 'Object not found.' });
        return;
      }
      const trk = simService.db.getTrackingStates(obj.simulationId, obj.id);
      seq = trk.map((s) => ({ x: s.estX, y: s.estY, t: s.timestampSec }));
    } else if (Array.isArray(points) && points.length >= 6) {
      seq = points.map((p: Record<string, unknown>, idx: number) => ({
        x: Number(p.x ?? 0),
        y: Number(p.y ?? 0),
        t: Number(p.t ?? idx),
      }));
    } else {
      res.status(400).json({ error: 'Provide either a valid objectId or at least 6 {x, y, t} points.' });
      return;
    }

    const features = extractMotionFeatures(seq);
    const result = simService.anomalyDetector.scoreFeatures(features);
    res.json({ ...result, features });
  });

  router.get('/analytics/overview', (req, res) => {
    const simIdParam = typeof req.query.simulationId === 'string' ? req.query.simulationId : undefined;
    const simulations = simService.db.listSimulations();
    const targetSim = simIdParam
      ? simulations.find((s) => s.id === simIdParam) ?? simulations[0] ?? null
      : simulations[0] ?? null;

    const allObjects = simService.db.listObjectsForSimulation();
    const activeObjects = targetSim ? simService.db.listObjectsForSimulation(targetSim.id) : [];
    const allAnomalies = simService.db.listAnomalies(undefined, 200);
    const activeAnomalies = targetSim ? simService.db.listAnomalies(targetSim.id, 60) : [];
    const predictions = targetSim ? simService.db.listPredictionsForSimulation(targetSim.id) : [];
    const modelPerformance = simService.getModelPerformance();
    const sysStatus = simService.getSystemStatus();

    const patternDistribution: Record<MovementPattern, number> = {
      straight: 0,
      curved: 0,
      zigzag: 0,
      irregular: 0,
      random: 0,
    };

    let confSum = 0;
    let confCount = 0;
    let irregularOrZigzagCount = 0;

    for (const obj of allObjects) {
      const cls = obj.classification?.predictedClass ?? obj.truePattern;
      patternDistribution[cls] = (patternDistribution[cls] ?? 0) + 1;
      if (cls === 'zigzag' || cls === 'irregular') irregularOrZigzagCount++;
      if (obj.classification) {
        confSum += obj.classification.confidence;
        confCount++;
      }
    }

    const activeTrackedCount = activeObjects.filter(
      (o) => o.latestTracking && o.latestTracking.trackStatus !== 'tentative',
    ).length || activeObjects.length;

    const anomalousEvents = allAnomalies.filter((a) => a.isAnomalous);

    res.json({
      kpis: {
        totalSimulations: simulations.length,
        totalSimulatedObjects: allObjects.length,
        currentlyTrackedObjects: activeTrackedCount,
        detectedIrregularOrZigzag: irregularOrZigzagCount,
        anomalyEventCount: anomalousEvents.length,
        avgModelConfidence: confCount > 0 ? Number((confSum / confCount).toFixed(4)) : 0,
        avgProcessingLatencyMs: sysStatus.avgLatencyMs,
      },
      activeSimulation: targetSim,
      simulations,
      activeObjects,
      recentEvents: activeAnomalies.slice(0, 12),
      allAnomalies: allAnomalies.slice(0, 40),
      predictions,
      patternDistribution,
      modelPerformance,
    });
  });

  router.get('/models/performance', (_req, res) => {
    res.json(simService.getModelPerformance());
  });

  router.get('/reports', (_req, res) => {
    res.json(simService.db.listReports());
  });

  router.post('/reports/export', (req, res) => {
    const { simulationId, format } = req.body ?? {};
    const sims = simService.db.listSimulations();
    const sim = typeof simulationId === 'string'
      ? simService.db.getSimulationById(simulationId)
      : sims[0] ?? null;

    if (!sim) {
      res.status(404).json({ error: 'Simulation not found for report generation.' });
      return;
    }

    const fmt = format === 'pdf' || format === 'csv' || format === 'json' ? format : 'csv';
    const objects = simService.db.listObjectsForSimulation(sim.id);
    const anomalies = simService.db.listAnomalies(sim.id, 100);
    const predictions = simService.db.listPredictionsForSimulation(sim.id);
    const reportId = `rep_${crypto.randomUUID().slice(0, 8)}`;

    const record = createReportMetadata(reportId, sim, fmt, objects, anomalies);
    simService.db.insertReport(record);

    if (fmt === 'csv') {
      const csv = buildCsvReport({ simulation: sim, objects, anomalies, predictions });
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="shieldx-${sim.id}.csv"`);
      res.send(csv);
      return;
    }

    if (fmt === 'pdf') {
      const pdfBuf = buildPdfReportBuffer({
        simulation: sim,
        objects,
        anomalies,
        predictions,
        modelMetrics: simService.getModelPerformance(),
      });
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="shieldx-${sim.id}.pdf"`);
      res.send(pdfBuf);
      return;
    }

    res.json({ report: record, simulation: sim, objects, anomalies, predictions });
  });

  router.get('/reports/:id/download', (req, res) => {
    const rec = simService.db.getReportById(req.params.id);
    if (!rec) {
      res.status(404).json({ error: 'Report not found.' });
      return;
    }
    const sim = simService.db.getSimulationById(rec.simulationId);
    if (!sim) {
      res.status(404).json({ error: 'Associated simulation no longer exists.' });
      return;
    }
    const objects = simService.db.listObjectsForSimulation(sim.id);
    const anomalies = simService.db.listAnomalies(sim.id, 100);
    const predictions = simService.db.listPredictionsForSimulation(sim.id);

    if (rec.format === 'pdf') {
      const pdfBuf = buildPdfReportBuffer({
        simulation: sim,
        objects,
        anomalies,
        predictions,
        modelMetrics: simService.getModelPerformance(),
      });
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="shieldx-${sim.id}.pdf"`);
      res.send(pdfBuf);
      return;
    }

    const csv = buildCsvReport({ simulation: sim, objects, anomalies, predictions });
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="shieldx-${sim.id}.csv"`);
    res.send(csv);
  });

  router.post('/assistant/analyze', async (req, res) => {
    const { question, simulationId } = req.body ?? {};
    if (typeof question !== 'string' || !question.trim()) {
      res.status(400).json({ error: 'question is required.' });
      return;
    }

    const sims = simService.db.listSimulations();
    const sim = typeof simulationId === 'string'
      ? simService.db.getSimulationById(simulationId) ?? sims[0] ?? null
      : sims[0] ?? null;

    const objects = sim ? simService.db.listObjectsForSimulation(sim.id) : [];
    const anomalies = sim ? simService.db.listAnomalies(sim.id, 20) : [];
    const predictions = sim ? simService.db.listPredictionsForSimulation(sim.id) : [];
    const modelMetrics = simService.getModelPerformance();

    const result = await geminiService.generateIntelligenceResponse({
      question: question.trim().slice(0, 1500),
      simulation: sim,
      objects,
      anomalies,
      predictions,
      modelMetrics,
    });

    if (result.error && result.available) {
      res.status(502).json(result);
      return;
    }
    res.json(result);
  });

  return router;
}
