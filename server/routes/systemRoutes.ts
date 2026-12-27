import { RequestHandler, Router } from 'express';
import type { AuthenticatedRequest } from '../middleware/auth.js';
import type { ArrClient } from '../services/arrClient.js';
import type { JellyfinClient } from '../services/jellyfinClient.js';
import type { SeerrClient } from '../services/seerrClient.js';
import type { TitleFactsStore } from '../store/titleFactsStore.js';
import type { SystemService } from '../services/systemService.js';
import type { VpnService } from '../services/vpnService.js';

interface SystemRoutesDeps {
  system: SystemService;
  vpn: VpnService;
  jellyfin: JellyfinClient;
  arr: ArrClient;
  seerr: SeerrClient;
  facts?: TitleFactsStore;
  requireAdmin: RequestHandler;
  requireAdminOrMod: RequestHandler;
}

export function createSystemRoutes({
  system,
  vpn,
  jellyfin,
  arr,
  seerr,
  facts,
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
      const result = await vpn.switchNode();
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

  router.post('/seerr/seasons', requireAdmin, async (_req, res) => {
    try {
      await seerr.useSonarrSeasons();
      facts?.clear();
      res.json({ ok: true });
    } catch (err) {
      res
        .status(502)
        .json({ error: err instanceof Error ? err.message : 'Could not change Seerr' });
    }
  });

  return router;
}
