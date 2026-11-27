# SHIELD-X
### AI Defence Surveillance & Aerial Trajectory Intelligence System

SHIELD-X is a full-stack, non-operational synthetic aerial surveillance and trajectory research platform. It simulates multi-object aerial kinematics (including configurable alternating **zigzag** maneuvers), performs multi-object **Kalman filtering**, classifies motion patterns using a trained **Random Forest** model, detects kinematic anomalies via an unsupervised **Isolation Forest**, compares **Kalman state-space** vs **ML sequence forecasting**, persists telemetry to **SQLite**, and offers a server-side **Gemini** intelligence assistant.

> All trajectories, telemetry, and classifications are synthetic and strictly intended for educational AI/ML research and analytical demonstrations.

---

## Architecture

- **Frontend**: React 19, TypeScript, Vite, Tailwind CSS v4, custom high-DPI HTML5 Canvas radar/airspace viewport, SVG scientific visualizations, WebSocket live stream client.
- **Backend**: Node.js 22, Express (`server.ts` + `server/routes/api.ts`), WebSocket (`ws` on `/ws`), `node:sqlite` (`DatabaseSync` with WAL mode and 9 relational tables).
- **ML & Tracking Engine (`server/ml/`)**:
  - `trajectoryGenerator.ts`: Parametric generators for `straight`, `curved`, `zigzag`, `irregular`, and `random` motion plus 6 presets.
  - `kalmanTracker.ts`: 4-state Constant-Velocity Kalman Filter `[x, y, vx, vy]` with Global Nearest-Neighbor (GNN) Mahalanobis data association.
  - `motionFeatures.ts`: 12 kinematic & geometric descriptors (`directionChanges`, `zigzagAlternationScore`, `headingVariation`, `meanCurvature`, `maxCurvature`, `lateralDisplacement`, `sinuosity`, `velocityMean`, `velocityVariation`, `accelerationVariation`, `pathIrregularity`, `movementConsistency`).
  - `motionClassifier.ts`: 28-tree CART Random Forest trained on 700 synthetic trajectories and evaluated on 150 held-out test samples.
  - `anomalyDetector.ts`: 80-tree Isolation Forest trained on 360 nominal trajectories, calibrated at the 95th validation percentile, evaluated on 200 held-out test trajectories with per-feature z-score attributions.
  - `trajectoryPredictor.ts`: Dual forecasting comparing Kalman extrapolation vs 10-horizon Random Forest sequence regressors with 95% uncertainty radii.
- **AI Intelligence Assistant**: Server-side `@google/genai` (`gemini-4-hydrogen`) grounded strictly in SQLite telemetry (`GEMINI_API_KEY` read on server only). Core simulation and ML modules remain fully functional even without an API key.

## Environment & Runtime Adaptation Note

In this workspace, Python ML packages (`numpy`, `scikit-learn`, `fastapi`) are not installed, while Node.js 22 (`node:sqlite`), Express, TypeScript (`tsx`), and `@google/genai` are natively supported. All ML training, inference, Kalman filtering, and persistence run natively in TypeScript on the Express backend (`server.ts`) so the full system runs self-contained on port `3000`.

## Running & Deployment

```bash
# Development (Express + WebSockets + Vite HMR-disabled middleware on port 3000)
npm run dev

# Verification tests (trajectory generator, Kalman, ML training, SQLite, reports)
npx tsx tests/verify_shieldx.ts

# Type-check & production frontend build
npm run lint
npm run build

# Production start (Node 22 native TypeScript execution on port 3000)
NODE_ENV=production npm start
```

Configure `GEMINI_API_KEY` in environment secrets to enable the Gemini AI Intelligence Assistant.
