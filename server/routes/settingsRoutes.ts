import { RequestHandler, Router } from 'express';
import {
  isValidBannerRotationSec,
  MAX_BANNER_ROTATION_SEC,
  MIN_BANNER_ROTATION_SEC,
  ServerSettingsStore,
} from '../store/serverSettingsStore.js';

interface SettingsRoutesDeps {
  settings: ServerSettingsStore;
  requireAuth: RequestHandler;
  requireAdmin: RequestHandler;
}

export function createSettingsRoutes({
  settings,
  requireAuth,
  requireAdmin,
}: SettingsRoutesDeps): Router {
  const router = Router();

  router.get('/general', requireAuth, (_req, res) => {
    res.json(settings.get());
  });

  router.put('/general', requireAdmin, (req, res) => {
    const { bannerRotationSec } = (req.body ?? {}) as { bannerRotationSec?: unknown };
    if (!isValidBannerRotationSec(bannerRotationSec)) {
      res.status(400).json({
        error: `Banner rotation must be 0 (off) or between ${MIN_BANNER_ROTATION_SEC} and ${MAX_BANNER_ROTATION_SEC} seconds`,
      });
      return;
    }
    res.json(settings.update({ bannerRotationSec }));
  });

  return router;
}
