import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import cookieParser from 'cookie-parser';
import { ROOT_DIR, env } from '../config/env.js';
import {
  corsMiddleware,
  httpsEnforcementMiddleware,
  securityHeadersMiddleware,
} from '../middleware/security.js';
import { globalApiLimiter } from '../middleware/rateLimit.js';
import { errorHandler, notFoundHandler } from '../middleware/errorHandler.js';
import statsRoutes from '../routes/statsRoutes.js';
import healthRoutes from '../routes/healthRoutes.js';
import captchaRoutes from '../routes/captchaRoutes.js';
import roomRoutes from '../routes/roomRoutes.js';
import moderationRoutes from '../routes/moderationRoutes.js';
import abuseRoutes from '../routes/abuseRoutes.js';
import adminRoutes from '../routes/adminRoutes.js';
import webhookRoutes from '../routes/webhookRoutes.js';

export function createApp() {
  const app = express();

  if (env.trustProxy > 0) {
    app.set('trust proxy', env.trustProxy);
  }
  app.disable('x-powered-by');

  app.use(httpsEnforcementMiddleware);
  app.use(securityHeadersMiddleware());
  app.use(corsMiddleware());

  // LiveKit webhooks must receive the raw body BEFORE JSON parsing
  app.use(
    '/api/webhooks',
    express.raw({ type: ['application/webhook+json', 'application/json'], limit: '1mb' }),
    webhookRoutes
  );

  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: false, limit: '1mb' }));
  app.use(cookieParser());

  app.use('/api', globalApiLimiter);

  app.use('/api/health', healthRoutes);
  app.use('/api/stats', statsRoutes);
  app.use('/api/captcha', captchaRoutes);
  app.use('/api/rooms', roomRoutes);
  app.use('/api/rooms', moderationRoutes);
  app.use('/api/abuse-reports', abuseRoutes);
  app.use('/api/admin', adminRoutes);

  app.use('/api/*', notFoundHandler);

  // Serve built frontend static bundle when available
  const distDir = path.join(ROOT_DIR, 'dist');
  if (fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    app.get('/', (_req, res) => {
      res.json({
        name: 'SP CONNECT API',
        status: 'running',
        hint: 'Run `npm run build` to serve the frontend bundle, or run Vite dev server with `npm run dev`.',
      });
    });
  }

  app.use(errorHandler);
  return app;
}
