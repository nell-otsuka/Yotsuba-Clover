import { Router } from 'express';
import { JellyfinClient } from '../services/jellyfinClient.js';

export function createHealthRoutes(jellyfin: JellyfinClient): Router {
  const router = Router();

  router.get('/', async (_req, res) => {
    const jellyfinOk = await jellyfin.ping();
    res.json({
      ok: true,
      jellyfin: jellyfinOk ? 'connected' : 'unreachable',
      timestamp: new Date().toISOString(),
    });
  });

  return router;
}
