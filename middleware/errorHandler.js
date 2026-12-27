import { env } from '../config/env.js';

export function notFoundHandler(req, res) {
  res.status(404).json({ error: `API route not found: ${req.method} ${req.originalUrl}` });
}

export function errorHandler(err, req, res, _next) {
  const statusCode = err.statusCode || err.status || (err.message?.includes('CORS') ? 403 : 500);
  if (statusCode >= 500) {
    console.error('[error]', req.method, req.originalUrl, err);
  }
  const message =
    statusCode >= 500 && env.isProd
      ? 'An internal server error occurred. Please try again later.'
      : err.message || 'Request failed.';

  res.status(statusCode).json({ error: message });
}

export function httpError(statusCode, message) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}
