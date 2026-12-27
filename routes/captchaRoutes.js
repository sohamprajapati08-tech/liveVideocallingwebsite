import { Router } from 'express';
import { createBuiltinCaptchaChallenge, getPublicCaptchaConfig } from '../services/captchaService.js';

const router = Router();

router.get('/config', (_req, res) => {
  res.json(getPublicCaptchaConfig());
});

router.get('/challenge', (_req, res) => {
  const config = getPublicCaptchaConfig();
  if (!config.enabled || config.provider !== 'builtin') {
    return res.json({ enabled: config.enabled, provider: config.provider, challenge: null });
  }
  return res.json({
    enabled: true,
    provider: 'builtin',
    challenge: createBuiltinCaptchaChallenge(),
  });
});

export default router;
