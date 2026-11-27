import 'dotenv/config';
import http from 'node:http';
import path from 'node:path';
import express from 'express';
import { createServer as createViteServer } from 'vite';
import { WebSocketServer } from 'ws';
import { ShieldDatabase } from './server/database/db.ts';
import { createApiRouter } from './server/routes/api.ts';
import { GeminiIntelligenceService } from './server/services/geminiService.ts';
import { SimulationService } from './server/services/simulationService.ts';

const PORT = Number(process.env.PORT || 3000);
const DB_PATH = process.env.DATABASE_PATH || './data/shieldx.db';

async function bootstrap() {
  const app = express();
  app.use(express.json({ limit: '2mb' }));

  // Scoped CORS headers for same-origin / configured APP_URL
  app.use((req, res, next) => {
    const allowedOrigin = process.env.APP_URL && process.env.APP_URL !== 'MY_APP_URL'
      ? process.env.APP_URL
      : req.headers.origin;
    if (allowedOrigin) {
      res.setHeader('Access-Control-Allow-Origin', allowedOrigin);
      res.setHeader('Vary', 'Origin');
    }
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  const db = new ShieldDatabase(DB_PATH);
  const simService = new SimulationService(db, './data/models');
  const geminiService = new GeminiIntelligenceService();

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (ws) => {
    ws.send(JSON.stringify({ type: 'system:ready', data: simService.getSystemStatus() }));
  });

  simService.setBroadcaster((payload) => {
    const msg = JSON.stringify(payload);
    for (const client of wss.clients) {
      if (client.readyState === 1) {
        client.send(msg);
      }
    }
  });

  app.use('/api', createApiRouter(simService, geminiService));

  // Initialize ML models & seed initial synthetic scenarios
  await simService.initializeOnStartup();

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`SHIELD-X server listening on http://0.0.0.0:${PORT} (mode=${isProd ? 'production' : 'development'})`);
  });
}

bootstrap().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
