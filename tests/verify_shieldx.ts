import assert from 'node:assert/strict';
import fs from 'node:fs';
import { ShieldDatabase } from '../server/database/db.ts';
import { runMultiObjectKalmanTracking } from '../server/ml/kalmanTracker.ts';
import { extractMotionFeatures } from '../server/ml/motionFeatures.ts';
import { buildPresetConfig, generateObjectTrajectory } from '../server/ml/trajectoryGenerator.ts';
import { buildCsvReport, buildPdfReportBuffer } from '../server/services/reportService.ts';
import { SimulationService } from '../server/services/simulationService.ts';

async function runTests() {
  const testDbPath = './data/verify_test.db';
  const testModelDir = './data/verify_models';
  fs.rmSync(testDbPath, { force: true });
  fs.rmSync(testModelDir, { recursive: true, force: true });

  console.log('1. Testing synthetic trajectory & zigzag generation...');
  const zzPoints = generateObjectTrajectory(
    'test_sim',
    'test_zz',
    {
      label: 'SIM-ZZ',
      pattern: 'zigzag',
      initialX: -50,
      initialY: 0,
      initialAltitudeKm: 7,
      speedKmPerSec: 1.5,
      headingDeg: 0,
      zigzagFrequencyHz: 0.1,
      lateralDisplacementKm: 9,
      turnRateDegPerSec: 0,
      measurementNoiseKm: 0.35,
    },
    50,
    1,
    1337,
  );
  assert.equal(zzPoints.length, 51, 'Expected 51 sampled trajectory points');
  const zzFeat = extractMotionFeatures(zzPoints.map((p) => ({ x: p.observedX, y: p.observedY, t: p.timestampSec })));
  assert.ok(zzFeat.directionChanges >= 4, `Expected >= 4 direction changes in zigzag, got ${zzFeat.directionChanges}`);
  assert.ok(zzFeat.zigzagAlternationScore > 0.35, `Expected zigzag alternation > 0.35, got ${zzFeat.zigzagAlternationScore}`);

  console.log('2. Testing 2D Kalman Filter & Multi-Object Tracking...');
  const map = new Map();
  map.set('test_zz', zzPoints);
  const trkMap = runMultiObjectKalmanTracking('test_sim', map, 0.35);
  const states = trkMap.get('test_zz') ?? [];
  assert.equal(states.length, zzPoints.length);
  assert.ok(states[states.length - 1].trackingConfidence > 0.3);

  console.log('3. Testing SQLite initialization, ML training, and held-out evaluation...');
  const db = new ShieldDatabase(testDbPath);
  const svc = new SimulationService(db, testModelDir);
  await svc.initializeOnStartup();
  const perf = svc.getModelPerformance();
  assert.equal(perf.classifier.trained, true);
  assert.ok(perf.classifier.accuracy >= 0.75, `Classifier accuracy unexpectedly low: ${perf.classifier.accuracy}`);
  assert.equal(perf.anomalyDetector.trained, true);
  assert.ok(perf.anomalyDetector.f1 >= 0.65, `Anomaly F1 unexpectedly low: ${perf.anomalyDetector.f1}`);
  assert.equal(perf.predictor.trained, true);
  assert.ok(perf.predictor.mlOverallMaeKm > 0);

  console.log('4. Testing simulation creation, persistence, motion analysis, anomaly detection & prediction...');
  const customCfg = buildPresetConfig('zigzag_analysis', 9090);
  const created = svc.createAndAnalyzeSimulation(customCfg);
  const reloadedSim = db.getSimulationById(created.id);
  assert.ok(reloadedSim !== null);
  const objs = db.listObjectsForSimulation(created.id);
  assert.equal(objs.length, 3);
  const pred = svc.computePrediction(objs[0].id, 30, 10);
  assert.ok(pred !== null && pred.mlForecast.length === 10 && pred.kalmanForecast.length === 10);

  console.log('5. Testing CSV & PDF report generation...');
  const anomalies = db.listAnomalies(created.id, 50);
  const predictions = db.listPredictionsForSimulation(created.id);
  const csv = buildCsvReport({ simulation: reloadedSim!, objects: objs, anomalies, predictions });
  assert.ok(csv.includes('SIM-001') && csv.includes('zigzag'));
  const pdfBuf = buildPdfReportBuffer({
    simulation: reloadedSim!,
    objects: objs,
    anomalies,
    predictions,
    modelMetrics: perf,
  });
  assert.ok(pdfBuf.byteLength > 500 && pdfBuf.subarray(0, 4).toString() === '%PDF');

  fs.rmSync(testDbPath, { force: true });
  fs.rmSync(testModelDir, { recursive: true, force: true });
  console.log('ALL SHIELD-X VERIFICATION TESTS PASSED.');
}

runTests().catch((err) => {
  console.error('TEST FAILURE:', err);
  process.exit(1);
});
