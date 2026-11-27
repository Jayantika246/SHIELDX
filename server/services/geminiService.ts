import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import type {
  AnomalyEventResult,
  ModelPerformanceBundle,
  PredictionComparisonResult,
  SimulatedObjectSummary,
  SimulationSummary,
} from '../types.ts';

export class GeminiIntelligenceService {
  private getClient(): GoogleGenAI | null {
    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
      return null;
    }
    return new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }

  isConfigured(): boolean {
    const apiKey = process.env.GEMINI_API_KEY?.trim();
    return Boolean(apiKey && apiKey !== 'MY_GEMINI_API_KEY');
  }

  async generateIntelligenceResponse(params: {
    question: string;
    simulation: SimulationSummary | null;
    objects: SimulatedObjectSummary[];
    anomalies: AnomalyEventResult[];
    predictions: PredictionComparisonResult[];
    modelMetrics: ModelPerformanceBundle;
  }): Promise<{
    available: boolean;
    model: string;
    answer: string;
    error?: string;
  }> {
    const client = this.getClient();
    if (!client) {
      return {
        available: false,
        model: 'none',
        answer: '',
        error:
          'GEMINI_API_KEY is not configured in environment secrets. All core SHIELD-X simulation, Kalman tracking, Random Forest classification, Isolation Forest anomaly detection, and forecasting pipelines remain fully operational locally.',
      };
    }

    const telemetryContext = {
      environment: 'Educational non-operational synthetic aerial surveillance research simulation',
      simulation: params.simulation
        ? {
            id: params.simulation.id,
            name: params.simulation.name,
            status: params.simulation.status,
            durationSec: params.simulation.durationSec,
            samplingHz: params.simulation.samplingHz,
            measurementNoiseKm: params.simulation.measurementNoiseKm,
            currentStep: params.simulation.currentStep,
            totalSteps: params.simulation.totalSteps,
          }
        : null,
      objects: params.objects.map((o) => ({
        callsign: o.callsign,
        trueSyntheticPattern: o.truePattern,
        latestTracking: o.latestTracking
          ? {
              estX: o.latestTracking.estX,
              estY: o.latestTracking.estY,
              estSpeedKmPerSec: o.latestTracking.estSpeedKmPerSec,
              estHeadingDeg: o.latestTracking.estHeadingDeg,
              positionUncertaintyKm: o.latestTracking.positionUncertaintyKm,
              trackingConfidence: o.latestTracking.trackingConfidence,
              trackStatus: o.latestTracking.trackStatus,
            }
          : null,
        motionClassification: o.classification
          ? {
              predictedClass: o.classification.predictedClass,
              confidence: o.classification.confidence,
              directionChanges: o.classification.features.directionChanges,
              zigzagAlternationScore: o.classification.features.zigzagAlternationScore,
              lateralDisplacementKm: o.classification.features.lateralDisplacement,
              headingVariation: o.classification.features.headingVariation,
              sinuosity: o.classification.features.sinuosity,
            }
          : null,
      })),
      anomalies: params.anomalies.slice(0, 12).map((a) => ({
        objectId: a.objectId,
        timestampSec: a.timestampSec,
        anomalyScore: a.anomalyScore,
        isAnomalous: a.isAnomalous,
        severity: a.severity,
        topFeatures: a.contributingFeatures.slice(0, 3).map((f) => `${f.label} (z=${f.zScore})`),
      })),
      predictionSummaries: params.predictions.map((p) => ({
        objectId: p.objectId,
        horizonSteps: p.horizonSteps,
        kalmanMaeKm: p.kalmanMaeKm,
        mlMaeKm: p.mlMaeKm,
      })),
      modelBenchmarks: {
        classifierAccuracy: params.modelMetrics.classifier.accuracy,
        classifierMacroF1: params.modelMetrics.classifier.macroF1,
        anomalyPrecision: params.modelMetrics.anomalyDetector.precision,
        anomalyRecall: params.modelMetrics.anomalyDetector.recall,
        kalmanForecastMaeKm: params.modelMetrics.predictor.kalmanOverallMaeKm,
        mlForecastMaeKm: params.modelMetrics.predictor.mlOverallMaeKm,
      },
    };

    const systemInstruction = `You are the SHIELD-X AI Trajectory Intelligence Analyst.
Strict operational and scientific rules:
1. Only cite measurements, classifications, confidence scores, anomaly scores, and prediction errors present in the provided JSON context. Never invent numbers, object IDs, or metrics.
2. All data comes from a synthetic, educational, non-operational aerial trajectory simulation.
3. Explicitly clarify when discussing zigzag or anomalous patterns that statistical motion-pattern classification or anomaly scores do NOT establish hostile intent or operational threats.
4. Keep explanations concise, precise, structured, and grounded in Kalman filtering, kinematic feature extraction, Random Forest classification, and Isolation Forest scoring.`;

    try {
      const response = await client.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `TELEMETRY_CONTEXT:\n${JSON.stringify(telemetryContext, null, 2)}\n\nUSER_QUERY:\n${params.question}`,
        config: {
          systemInstruction,
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        },
      });
      return {
        available: true,
        model: 'gemini-4-hydrogen',
        answer: response.text ?? 'No analytical summary was returned.',
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unknown Gemini API error';
      return {
        available: true,
        model: 'gemini-4-hydrogen',
        answer: '',
        error: msg,
      };
    }
  }
}
