import { jsPDF } from 'jspdf';
import type {
  AnomalyEventResult,
  GeneratedReportRecord,
  ModelPerformanceBundle,
  PredictionComparisonResult,
  SimulatedObjectSummary,
  SimulationSummary,
} from '../types.ts';

function csvEscape(value: string | number | boolean | null | undefined): string {
  const s = value === null || value === undefined ? '' : String(value);
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function buildCsvReport(params: {
  simulation: SimulationSummary;
  objects: SimulatedObjectSummary[];
  anomalies: AnomalyEventResult[];
  predictions: PredictionComparisonResult[];
}): string {
  const lines: string[] = [];
  lines.push('SHIELD-X Synthetic Trajectory Intelligence Report');
  lines.push(`Simulation,${csvEscape(params.simulation.name)}`);
  lines.push(`Simulation ID,${csvEscape(params.simulation.id)}`);
  lines.push(`Duration (s),${params.simulation.durationSec}`);
  lines.push(`Sampling Rate (Hz),${params.simulation.samplingHz}`);
  lines.push(`Measurement Noise (km),${params.simulation.measurementNoiseKm}`);
  lines.push('');
  lines.push(
    [
      'Callsign',
      'True Synthetic Pattern',
      'Predicted Class',
      'Classifier Confidence',
      'Direction Changes',
      'Zigzag Alternation Score',
      'Lateral Displacement (km)',
      'Sinuosity',
      'Mean Speed (km/s)',
      'Latest Anomaly Score',
      'Anomaly Severity',
      'Kalman Forecast MAE (km)',
      'ML Forecast MAE (km)',
    ].join(','),
  );

  for (const obj of params.objects) {
    const cls = obj.classification;
    const anom = params.anomalies.find((a) => a.objectId === obj.id);
    const pred = params.predictions.find((p) => p.objectId === obj.id);

    lines.push(
      [
        csvEscape(obj.callsign),
        csvEscape(obj.truePattern),
        csvEscape(cls?.predictedClass ?? 'pending'),
        cls ? cls.confidence.toFixed(4) : '',
        cls ? cls.features.directionChanges : '',
        cls ? cls.features.zigzagAlternationScore.toFixed(4) : '',
        cls ? cls.features.lateralDisplacement.toFixed(4) : '',
        cls ? cls.features.sinuosity.toFixed(4) : '',
        cls ? cls.features.velocityMean.toFixed(4) : '',
        anom ? anom.anomalyScore.toFixed(4) : '',
        csvEscape(anom?.severity ?? 'normal'),
        pred?.kalmanMaeKm !== null && pred?.kalmanMaeKm !== undefined ? pred.kalmanMaeKm.toFixed(4) : '',
        pred?.mlMaeKm !== null && pred?.mlMaeKm !== undefined ? pred.mlMaeKm.toFixed(4) : '',
      ].join(','),
    );
  }

  return lines.join('\n');
}

export function buildPdfReportBuffer(params: {
  simulation: SimulationSummary;
  objects: SimulatedObjectSummary[];
  anomalies: AnomalyEventResult[];
  predictions: PredictionComparisonResult[];
  modelMetrics: ModelPerformanceBundle;
}): Buffer {
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  let y = 48;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.text('SHIELD-X Analytical Trajectory Intelligence Report', 40, y);
  y += 20;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(90);
  doc.text(
    'Educational Synthetic Research Environment | Non-Operational Simulation Telemetry',
    40,
    y,
  );
  y += 22;

  doc.setTextColor(20);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text(`Scenario: ${params.simulation.name}`, 40, y);
  y += 16;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.text(
    `ID: ${params.simulation.id}   |   Duration: ${params.simulation.durationSec}s   |   Sampling: ${params.simulation.samplingHz} Hz   |   Noise: ${params.simulation.measurementNoiseKm} km`,
    40,
    y,
  );
  y += 24;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text('1. Tracked Object Classifications & Kinematics', 40, y);
  y += 16;

  doc.setFont('courier', 'bold');
  doc.setFontSize(8.5);
  doc.text('CALLSIGN   TRUE       PREDICTED  CONF    DIR_CHG  ZIGZAG   ANOMALY   KALMAN_MAE', 40, y);
  y += 12;
  doc.setFont('courier', 'normal');

  for (const obj of params.objects) {
    if (y > 760) {
      doc.addPage();
      y = 48;
    }
    const cls = obj.classification;
    const anom = params.anomalies.find((a) => a.objectId === obj.id);
    const pred = params.predictions.find((p) => p.objectId === obj.id);
    const line = [
      obj.callsign.padEnd(10),
      obj.truePattern.padEnd(10),
      (cls?.predictedClass ?? '-').padEnd(10),
      (cls ? `${(cls.confidence * 100).toFixed(1)}%` : '-').padEnd(7),
      (cls ? String(cls.features.directionChanges) : '-').padEnd(8),
      (cls ? cls.features.zigzagAlternationScore.toFixed(2) : '-').padEnd(8),
      (anom ? `${anom.anomalyScore.toFixed(3)}(${anom.severity[0].toUpperCase()})` : '-').padEnd(10),
      pred?.kalmanMaeKm !== null && pred?.kalmanMaeKm !== undefined ? `${pred.kalmanMaeKm.toFixed(2)}km` : '-',
    ].join(' ');
    doc.text(line, 40, y);
    y += 13;
  }

  y += 16;
  if (y > 720) {
    doc.addPage();
    y = 48;
  }
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text('2. Evaluated ML Model Benchmarks (Held-Out Test Sets)', 40, y);
  y += 16;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.text(
    `Motion Classifier (${params.modelMetrics.classifier.modelName}): Accuracy ${(params.modelMetrics.classifier.accuracy * 100).toFixed(1)}%, Macro F1 ${(params.modelMetrics.classifier.macroF1 * 100).toFixed(1)}%`,
    40,
    y,
  );
  y += 14;
  doc.text(
    `Anomaly Detector (${params.modelMetrics.anomalyDetector.modelName}): Precision ${(params.modelMetrics.anomalyDetector.precision * 100).toFixed(1)}%, Recall ${(params.modelMetrics.anomalyDetector.recall * 100).toFixed(1)}%`,
    40,
    y,
  );
  y += 14;
  doc.text(
    `Trajectory Predictor: Kalman MAE ${params.modelMetrics.predictor.kalmanOverallMaeKm.toFixed(3)} km vs ML Sequence MAE ${params.modelMetrics.predictor.mlOverallMaeKm.toFixed(3)} km`,
    40,
    y,
  );
  y += 22;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text('3. Recent Analytical Anomaly Findings', 40, y);
  y += 16;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);

  const flagged = params.anomalies.filter((a) => a.isAnomalous).slice(0, 8);
  if (flagged.length === 0) {
    doc.text('No anomalous kinematic events exceeded the calibrated Isolation Forest threshold.', 40, y);
  } else {
    for (const ev of flagged) {
      if (y > 760) {
        doc.addPage();
        y = 48;
      }
      const wrapped = doc.splitTextToSize(
        `[t=${ev.timestampSec}s | score=${ev.anomalyScore.toFixed(3)} | ${ev.severity.toUpperCase()}] ${ev.summary}`,
        510,
      );
      doc.text(wrapped, 40, y);
      y += wrapped.length * 12 + 4;
    }
  }

  const arrayBuffer = doc.output('arraybuffer');
  return Buffer.from(arrayBuffer);
}

export function buildReportSummaryJson(
  simulation: SimulationSummary,
  objects: SimulatedObjectSummary[],
  anomalies: AnomalyEventResult[],
): string {
  const patternCounts: Record<string, number> = {};
  for (const obj of objects) {
    const cls = obj.classification?.predictedClass ?? obj.truePattern;
    patternCounts[cls] = (patternCounts[cls] ?? 0) + 1;
  }
  return JSON.stringify({
    simulationName: simulation.name,
    objectCount: objects.length,
    anomalousCount: anomalies.filter((a) => a.isAnomalous).length,
    patternCounts,
  });
}

export function createReportMetadata(
  id: string,
  simulation: SimulationSummary,
  format: 'csv' | 'pdf' | 'json',
  objects: SimulatedObjectSummary[],
  anomalies: AnomalyEventResult[],
): GeneratedReportRecord {
  return {
    id,
    simulationId: simulation.id,
    simulationName: simulation.name,
    title: `${simulation.name} — ${format.toUpperCase()} Intelligence Export`,
    format,
    summaryJson: buildReportSummaryJson(simulation, objects, anomalies),
    createdAt: new Date().toISOString(),
  };
}
