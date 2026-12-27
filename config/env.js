import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export const ROOT_DIR = path.resolve(__dirname, '..');

dotenv.config({ path: path.join(ROOT_DIR, '.env') });

function parseBool(value, fallback = false) {
  if (value === undefined || value === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(String(value).trim().toLowerCase());
}

function parseIntVal(value, fallback, { min = 0, max = Number.MAX_SAFE_INTEGER } = {}) {
  const num = Number.parseInt(String(value ?? ''), 10);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, num));
}

function parseOrigins(raw) {
  const defaults = [
    'http://localhost:5173',
    'http://127.0.0.1:5173',
    'http://localhost:4000',
    'http://127.0.0.1:4000',
  ];
  if (!raw || !raw.trim()) return defaults;
  return raw
    .split(',')
    .map((origin) => origin.trim().replace(/\/+$/, ''))
    .filter(Boolean);
}

function parseIceServers(raw) {
  if (!raw || !raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    console.warn('[config] Invalid ICE_SERVERS_JSON; ignoring custom ICE servers.');
    return [];
  }
}

const nodeEnv = (process.env.NODE_ENV || 'development').trim();
const isProd = nodeEnv === 'production';

export const env = {
  nodeEnv,
  isProd,
  port: parseIntVal(process.env.PORT, 4000, { min: 1, max: 65535 }),
  appUrl: (process.env.APP_URL || 'http://localhost:5173').replace(/\/+$/, ''),
  publicApiUrl: (process.env.PUBLIC_API_URL || 'http://localhost:4000').replace(/\/+$/, ''),
  trustProxy: parseIntVal(process.env.TRUST_PROXY, 0, { min: 0, max: 5 }),
  requireHttps: parseBool(process.env.REQUIRE_HTTPS, isProd),
  allowedOrigins: parseOrigins(process.env.ALLOWED_ORIGINS),

  sessionSecret: process.env.SESSION_SECRET || '',
  captchaHmacSecret: process.env.CAPTCHA_HMAC_SECRET || '',

  livekit: {
    url: (process.env.LIVEKIT_URL || 'ws://127.0.0.1:7880').trim(),
    httpUrl: (process.env.LIVEKIT_HTTP_URL || 'http://127.0.0.1:7880').trim(),
    apiKey: (process.env.LIVEKIT_API_KEY || '').trim(),
    apiSecret: (process.env.LIVEKIT_API_SECRET || '').trim(),
    tokenTtlSeconds: parseIntVal(process.env.LIVEKIT_TOKEN_TTL_SECONDS, 900, { min: 60, max: 3600 }),
    iceServers: parseIceServers(process.env.ICE_SERVERS_JSON),
    preferredVideoCodec: ['vp8', 'h264', 'vp9'].includes(
      (process.env.PREFERRED_VIDEO_CODEC || 'vp8').toLowerCase()
    )
      ? (process.env.PREFERRED_VIDEO_CODEC || 'vp8').toLowerCase()
      : 'vp8',
  },

  rooms: {
    defaultMaxParticipants: parseIntVal(process.env.DEFAULT_MAX_PARTICIPANTS, 16, { min: 2, max: 100 }),
    absoluteMaxParticipants: parseIntVal(process.env.ABSOLUTE_MAX_PARTICIPANTS, 50, { min: 2, max: 250 }),
    emptyTimeoutMinutes: parseIntVal(process.env.ROOM_EMPTY_TIMEOUT_MINUTES, 30, { min: 1, max: 1440 }),
    maxDurationHours: parseIntVal(process.env.ROOM_MAX_DURATION_HOURS, 12, { min: 1, max: 168 }),
    cleanupIntervalSeconds: parseIntVal(process.env.CLEANUP_INTERVAL_SECONDS, 60, { min: 10, max: 3600 }),
  },

  db: {
    client: (process.env.DB_CLIENT || 'sqlite').trim().toLowerCase() === 'postgres' ? 'postgres' : 'sqlite',
    sqlitePath: path.isAbsolute(process.env.SQLITE_DB_PATH || '')
      ? process.env.SQLITE_DB_PATH
      : path.resolve(ROOT_DIR, process.env.SQLITE_DB_PATH || './database/sp-connect.sqlite'),
    databaseUrl: (process.env.DATABASE_URL || '').trim(),
    pgPoolMax: parseIntVal(process.env.PG_POOL_MAX, 20, { min: 1, max: 100 }),
    pgSsl: parseBool(process.env.PG_SSL, false),
  },

  admin: {
    username: (process.env.ADMIN_USERNAME || '').trim(),
    password: process.env.ADMIN_PASSWORD || '',
    sessionTtlHours: parseIntVal(process.env.ADMIN_SESSION_TTL_HOURS, 8, { min: 1, max: 168 }),
  },

  captcha: {
    enabled: parseBool(process.env.ENABLE_CAPTCHA, false),
    provider: (process.env.CAPTCHA_PROVIDER || 'builtin').trim().toLowerCase() === 'turnstile'
      ? 'turnstile'
      : 'builtin',
    turnstileSiteKey: (process.env.TURNSTILE_SITE_KEY || '').trim(),
    turnstileSecretKey: (process.env.TURNSTILE_SECRET_KEY || '').trim(),
  },

  rateLimit: {
    windowMs: parseIntVal(process.env.RATE_LIMIT_WINDOW_MS, 15 * 60 * 1000, { min: 1000 }),
    globalMax: parseIntVal(process.env.RATE_LIMIT_GLOBAL_MAX, 300, { min: 10 }),
    roomCreateMax: parseIntVal(process.env.RATE_LIMIT_ROOM_CREATE_MAX, 20, { min: 1 }),
    roomJoinMax: parseIntVal(process.env.RATE_LIMIT_ROOM_JOIN_MAX, 60, { min: 1 }),
    abuseReportMax: parseIntVal(process.env.RATE_LIMIT_ABUSE_REPORT_MAX, 10, { min: 1 }),
    adminLoginMax: parseIntVal(process.env.RATE_LIMIT_ADMIN_LOGIN_MAX, 10, { min: 1 }),
  },
};

export function isLiveKitConfigured() {
  return Boolean(
    env.livekit.url &&
    env.livekit.apiKey &&
    env.livekit.apiSecret &&
    !env.livekit.apiKey.startsWith('replace-with-') &&
    !env.livekit.apiSecret.startsWith('replace-with-')
  );
}

export function validateStartupConfig() {
  const warnings = [];
  const errors = [];

  if (env.isProd) {
    if (!env.sessionSecret || env.sessionSecret.length < 32 || env.sessionSecret.startsWith('replace-with-')) {
      errors.push('SESSION_SECRET must be set to a strong random string (>=32 chars) in production.');
    }
    if (!isLiveKitConfigured()) {
      errors.push('LIVEKIT_API_KEY and LIVEKIT_API_SECRET must be configured in production.');
    }
    if (env.livekit.url.startsWith('ws://')) {
      warnings.push('LIVEKIT_URL uses ws:// in production. Use wss:// over TLS.');
    }
    if (!env.requireHttps) {
      warnings.push('REQUIRE_HTTPS is false in production. HTTPS is strongly recommended for WebRTC.');
    }
    if (env.db.client === 'postgres' && !env.db.databaseUrl) {
      errors.push('DATABASE_URL is required when DB_CLIENT=postgres.');
    }
  } else {
    if (!isLiveKitConfigured()) {
      warnings.push(
        'LiveKit credentials are not configured in .env yet. Copy .env.example to .env and configure LIVEKIT_URL, LIVEKIT_API_KEY, and LIVEKIT_API_SECRET for real SFU video calling.'
      );
    }
    if (!env.sessionSecret || env.sessionSecret.startsWith('replace-with-')) {
      warnings.push('Using ephemeral dev SESSION_SECRET. Set SESSION_SECRET in .env for persistent sessions.');
    }
  }

  return { errors, warnings };
}
