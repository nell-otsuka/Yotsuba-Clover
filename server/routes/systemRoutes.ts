import { RequestHandler, Router } from 'express';
import { AuthenticatedRequest } from '../middleware/auth.js';
import { ArrClient } from '../services/arrClient.js';
import { JellyfinClient } from '../services/jellyfinClient.js';
import { SeerrClient } from '../services/seerrClient.js';
import { SystemService } from '../services/systemService.js';
import { VpnService } from '../services/vpnService.js';

interface SystemRoutesDeps {
  system: SystemService;
  vpn: VpnService;
  jellyfin: JellyfinClient;
  arr: ArrClient;
  seerr: SeerrClient;
  requireAdmin: RequestHandler;
  requireAdminOrMod: RequestHandler;
}

export function createSystemRoutes({
  system,
  vpn,
  jellyfin,
  arr,
  seerr,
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
      res.json({ ok: true });
    } catch (err) {
      res
        .status(502)
        .json({ error: err instanceof Error ? err.message : 'Could not change Seerr' });
    }
  });

  router.get('/download-settings', requireAdminOrMod, async (_req, res) => {
    try {
      res.json(await arr.getDownloadSettings());
    } catch (err) {
      res
        .status(502)
        .json({ error: err instanceof Error ? err.message : 'Could not load settings' });
    }
  });

  router.put('/download-settings', requireAdmin, async (req, res) => {
    const { minSeeders } = (req.body ?? {}) as { minSeeders?: unknown };
    if (
      typeof minSeeders !== 'number' ||
      !Number.isInteger(minSeeders) ||
      minSeeders < 1 ||
      minSeeders > 50
    ) {
      res.status(400).json({ error: 'Minimum seeders must be between 1 and 50' });
      return;
    }
    try {
      await arr.updateDownloadSettings({ minSeeders });
      res.json(await arr.getDownloadSettings());
    } catch (err) {
      res
        .status(502)
        .json({ error: err instanceof Error ? err.message : 'Could not save settings' });
    }
  });

  return router;
}
