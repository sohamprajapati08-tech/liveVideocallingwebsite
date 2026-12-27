import helmet from 'helmet';
import cors from 'cors';
import { env } from '../config/env.js';

export function buildCorsOptions() {
  const allowSet = new Set(env.allowedOrigins);
  return {
    origin(origin, callback) {
      // Allow same-origin / server-to-server / curl requests without Origin header
      if (!origin) return callback(null, true);
      const normalized = origin.replace(/\/+$/, '');
      if (allowSet.has(normalized)) {
        return callback(null, true);
      }
      if (!env.isProd && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(normalized)) {
        return callback(null, true);
      }
      return callback(new Error(`Origin ${origin} is not allowed by CORS policy.`));
    },
    credentials: true,
    methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Room-Session', 'X-Requested-With'],
  };
}

export function httpsEnforcementMiddleware(req, res, next) {
  if (!env.requireHttps) return next();
  if (req.path === '/api/health') return next();

  const forwardedProto = req.headers['x-forwarded-proto'];
  const isSecure = req.secure || forwardedProto === 'https';
  if (isSecure) return next();

  if (req.method === 'GET' && !req.path.startsWith('/api/')) {
    let targetOrigin = '';
    try {
      const appOrigin = new URL(env.appUrl);
      if (appOrigin.protocol === 'https:') {
        targetOrigin = appOrigin.origin;
      }
    } catch {
      targetOrigin = '';
    }
    const rawHost = String(req.headers.host || '').trim();
    const isAllowedHost = env.allowedOrigins.some((origin) => {
      try {
        return new URL(origin).host === rawHost;
      } catch {
        return false;
      }
    });
    if (isAllowedHost) {
      targetOrigin = `https://${rawHost}`;
    }
    if (targetOrigin) {
      return res.redirect(308, `${targetOrigin}${req.originalUrl}`);
    }
  }
  return res.status(426).json({
    error: 'HTTPS is required in production for WebRTC camera, microphone, and session security.',
  });
}

export function securityHeadersMiddleware() {
  const connectSrc = ["'self'", 'ws:', 'wss:', ...env.allowedOrigins];
  if (env.livekit.url) {
    try {
      const u = new URL(env.livekit.url);
      connectSrc.push(u.origin);
      connectSrc.push(`${u.protocol === 'wss:' ? 'https:' : 'http:'}//${u.host}`);
    } catch {
      // ignore invalid URL during dev
    }
  }
  if (env.captcha.provider === 'turnstile') {
    connectSrc.push('https://challenges.cloudflare.com');
  }

  return helmet({
    contentSecurityPolicy: env.isProd
      ? {
          directives: {
            defaultSrc: ["'self'"],
            scriptSrc: [
              "'self'",
              ...(env.captcha.provider === 'turnstile' ? ['https://challenges.cloudflare.com'] : []),
            ],
            styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
            fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
            imgSrc: ["'self'", 'data:', 'blob:'],
            mediaSrc: ["'self'", 'blob:'],
            connectSrc,
            frameSrc:
              env.captcha.provider === 'turnstile' ? ['https://challenges.cloudflare.com'] : ["'none'"],
            objectSrc: ["'none'"],
            ...(env.requireHttps ? { upgradeInsecureRequests: [] } : {}),
          },
        }
      : false,
    crossOriginEmbedderPolicy: false,
    hsts: env.requireHttps ? { maxAge: 31536000, includeSubDomains: true } : false,
  });
}

export function corsMiddleware() {
  return cors(buildCorsOptions());
}

export function sanitizeControlChars(value) {
  if (typeof value !== 'string') return '';
  return value.replace(/[\u0000-\u001F\u007F]/g, '').trim();
}
