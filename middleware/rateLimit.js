import rateLimit from 'express-rate-limit';
import { env } from '../config/env.js';

function createLimiter({ windowMs, max, message }) {
  return rateLimit({
    windowMs,
    max,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: message },
  });
}

export const globalApiLimiter = createLimiter({
  windowMs: env.rateLimit.windowMs,
  max: env.rateLimit.globalMax,
  message: 'Too many requests. Please wait a few minutes and try again.',
});

export const roomCreateLimiter = createLimiter({
  windowMs: env.rateLimit.windowMs,
  max: env.rateLimit.roomCreateMax,
  message: 'Room creation limit reached. Please wait before creating another room.',
});

export const roomJoinLimiter = createLimiter({
  windowMs: env.rateLimit.windowMs,
  max: env.rateLimit.roomJoinMax,
  message: 'Too many join attempts. Please slow down and try again shortly.',
});

export const waitingPollLimiter = createLimiter({
  windowMs: 5 * 60 * 1000,
  max: 180,
  message: 'Too many waiting room status checks. Please wait a moment.',
});

export const abuseReportLimiter = createLimiter({
  windowMs: env.rateLimit.windowMs,
  max: env.rateLimit.abuseReportMax,
  message: 'Too many abuse reports submitted from this address. Please try again later.',
});

export const adminLoginLimiter = createLimiter({
  windowMs: env.rateLimit.windowMs,
  max: env.rateLimit.adminLoginMax,
  message: 'Too many admin login attempts. Please wait before trying again.',
});
