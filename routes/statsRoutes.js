import { Router } from 'express';
import { getLivePublicStats } from '../services/statsService.js';

const router = Router();

router.get('/', async (_req, res, next) => {
  try {
    const stats = await getLivePublicStats();
    res.json(stats);
  } catch (err) {
    next(err);
  }
});

export default router;
