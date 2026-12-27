import crypto from 'node:crypto';
import { env } from '../config/env.js';
import { httpError } from '../middleware/errorHandler.js';

const EPHEMERAL_SECRET = crypto.randomBytes(32).toString('hex');

function getSecret() {
  if (env.captchaHmacSecret && !env.captchaHmacSecret.startsWith('replace-with-')) {
    return env.captchaHmacSecret;
  }
  return EPHEMERAL_SECRET;
}

function signPayload(payload) {
  return crypto.createHmac('sha256', getSecret()).update(payload).digest('base64url');
}

export function getPublicCaptchaConfig() {
  return {
    enabled: env.captcha.enabled,
    provider: env.captcha.provider,
    siteKey: env.captcha.provider === 'turnstile' ? env.captcha.turnstileSiteKey : null,
  };
}

export function createBuiltinCaptchaChallenge() {
  const a = crypto.randomInt(2, 19);
  const b = crypto.randomInt(2, 19);
  const expiresAt = Date.now() + 5 * 60 * 1000;
  const nonce = crypto.randomBytes(8).toString('hex');
  const expected = String(a + b);

  const payloadObj = { e: expiresAt, n: nonce, h: signPayload(`${nonce}:${expected}:${expiresAt}`) };
  const token = Buffer.from(JSON.stringify(payloadObj)).toString('base64url');
  const signature = signPayload(token);

  return {
    provider: 'builtin',
    question: `What is ${a} + ${b}?`,
    token: `${token}.${signature}`,
    expiresAt: new Date(expiresAt).toISOString(),
  };
}

async function verifyTurnstileToken(token, remoteIp) {
  if (!env.captcha.turnstileSecretKey) {
    throw httpError(500, 'Turnstile CAPTCHA secret is not configured on the server.');
  }
  if (!token) {
    throw httpError(400, 'Please complete the CAPTCHA verification.');
  }

  const form = new URLSearchParams();
  form.append('secret', env.captcha.turnstileSecretKey);
  form.append('response', token);
  if (remoteIp) form.append('remoteip', remoteIp);

  const response = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
    method: 'POST',
    body: form,
  });
  const data = await response.json();
  if (!data.success) {
    throw httpError(400, 'CAPTCHA verification failed. Please try again.');
  }
  return true;
}

function verifyBuiltinChallenge(token, answer) {
  if (!token || !answer) {
    throw httpError(400, 'Please complete the human verification challenge.');
  }
  const parts = String(token).split('.');
  if (parts.length !== 2) {
    throw httpError(400, 'Invalid verification challenge token.');
  }

  const [payloadB64, signature] = parts;
  const expectedSig = signPayload(payloadB64);
  const sigBuf = Buffer.from(signature);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    throw httpError(400, 'Verification challenge signature is invalid.');
  }

  let parsed;
  try {
    parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
  } catch {
    throw httpError(400, 'Malformed verification challenge.');
  }

  if (Date.now() > Number(parsed.e)) {
    throw httpError(400, 'Verification challenge expired. Please refresh and try again.');
  }

  const candidateHash = signPayload(`${parsed.n}:${String(answer).trim()}:${parsed.e}`);
  const candBuf = Buffer.from(candidateHash);
  const storedBuf = Buffer.from(String(parsed.h || ''));
  if (candBuf.length !== storedBuf.length || !crypto.timingSafeEqual(candBuf, storedBuf)) {
    throw httpError(400, 'Incorrect verification answer. Please try again.');
  }

  return true;
}

export async function verifyCaptchaIfEnabled({ captchaToken, captchaAnswer, remoteIp }) {
  if (!env.captcha.enabled) return true;
  if (env.captcha.provider === 'turnstile') {
    return verifyTurnstileToken(captchaToken, remoteIp);
  }
  return verifyBuiltinChallenge(captchaToken, captchaAnswer);
}
