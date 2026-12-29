import { RequestHandler, Router } from 'express';
import type { AnimeSchedule } from '../services/animeSchedule.js';
import type { ArrClient } from '../services/arrClient.js';

interface ScheduleRoutesDeps {
  arr: ArrClient;
  animeSchedule: Pick<AnimeSchedule, 'adapt'>;
  requireAuth: RequestHandler;
}

export function createScheduleRoutes({ arr, animeSchedule, requireAuth }: ScheduleRoutesDeps): Router {
  const router = Router();

  router.get('/', requireAuth, async (_req, res) => {
    try {
      res.json(await arr.getCalendar(animeSchedule.adapt));
    } catch (err) {
      res
        .status(502)
        .json({ error: err instanceof Error ? err.message : 'Failed to load schedule' });
    }
  });

  return router;
}
