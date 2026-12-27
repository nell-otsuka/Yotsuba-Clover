import { RequestHandler, Router } from 'express';
import type { ArrClient } from '../services/arrClient.js';

interface ScheduleRoutesDeps {
  arr: ArrClient;
  requireAuth: RequestHandler;
}

export function createScheduleRoutes({ arr, requireAuth }: ScheduleRoutesDeps): Router {
  const router = Router();

  router.get('/', requireAuth, async (_req, res) => {
    try {
      res.json(await arr.getCalendar());
    } catch (err) {
      res
        .status(502)
        .json({ error: err instanceof Error ? err.message : 'Failed to load schedule' });
    }
  });

  return router;
}
