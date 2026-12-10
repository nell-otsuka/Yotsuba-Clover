import { RequestHandler, Router } from 'express';
import { AuthenticatedRequest } from '../middleware/auth.js';
import { ArrClient } from '../services/arrClient.js';
import { JellyfinClient } from '../services/jellyfinClient.js';
import { SystemService } from '../services/systemService.js';

interface SystemRoutesDeps {
  system: SystemService;
  jellyfin: JellyfinClient;
  arr: ArrClient;
  requireAdmin: RequestHandler;
  requireAdminOrMod: RequestHandler;
}

export function createSystemRoutes({
  system,
  jellyfin,
  arr,
  requireAdmin,
  requireAdminOrMod,
}: SystemRoutesDeps): Router {
  const router = Router();

  router.get('/status', requireAdminOrMod, async (_req, res) => {
    try {
      const status = await system.getStatus();
      res.json(status);
    } catch (err) {
      res
        .status(502)
        .json({ error: err instanceof Error ? err.message : 'System check failed' });
    }
  });

  router.post('/vpn/switch', requireAdmin, async (_req, res) => {
    try {
      const result = await system.switchVpnNode();
      res.json({ ok: true, vpnNode: result.vpnNode });
    } catch (err) {
      res
        .status(500)
        .json({ error: err instanceof Error ? err.message : 'VPN restart failed' });
    }
  });

  router.post('/jellyfin/scan', requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      await jellyfin.refreshLibrary(req.session!.jellyfinToken);
      res.json({ ok: true });
    } catch (err) {
      res
        .status(502)
        .json({ error: err instanceof Error ? err.message : 'Jellyfin scan failed' });
    }
  });

  router.post('/prowlarr/sync', requireAdmin, async (_req, res) => {
    try {
      await arr.syncProwlarrIndexers();
      res.json({ ok: true });
    } catch (err) {
      res
        .status(502)
        .json({ error: err instanceof Error ? err.message : 'Prowlarr sync failed' });
    }
  });

  return router;
}
