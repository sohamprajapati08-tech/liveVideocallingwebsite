import { Router } from 'express';
import { getServerHealthDetails } from '../services/adminService.js';

const router = Router();

router.get('/', async (_req, res, next) => {
  try {
    const health = await getServerHealthDetails();
    // Only expose minimal public-safe health fields on unauthenticated endpoint
    res.status(health.database.healthy ? 200 : 503).json({
      status: health.status,
      uptimeSeconds: health.uptimeSeconds,
      database: {
        client: health.database.client,
        healthy: health.database.healthy,
      },
      livekit: {
        configured: health.livekit.configured,
        reachable: health.livekit.reachable,
        status: health.livekit.status,
      },
      timestamp: health.timestamp,
    });
  } catch (err) {
    next(err);
  }
});

export default router;
