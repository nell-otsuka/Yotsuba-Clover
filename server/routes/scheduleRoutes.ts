import { RequestHandler, Router } from 'express';
import { ArrClient } from '../services/arrClient.js';

interface ScheduleRoutesDeps {
  arr: ArrClient;
  requireAuth: RequestHandler;
}

export function createScheduleRoutes({ arr, requireAuth }: ScheduleRoutesDeps): Router {
  const router = Router();

  router.get('/', requireAuth, async (req, res) => {
    const days = Math.min(60, Math.max(7, Number(req.query.days) || 21));
    try {
      const events = await arr.getCalendar(days);
      res.json({ events });
    } catch (err) {
      res
        .status(502)
        .json({ error: err instanceof Error ? err.message : 'Failed to load schedule' });
    }
  });

  return router;
}
