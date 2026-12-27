import { Router } from 'express';
import type { RequestHandler } from 'express';
import type { AuthenticatedRequest } from '../middleware/auth.js';
import type { ArrClient } from '../services/arrClient.js';
import type { JellyfinClient } from '../services/jellyfinClient.js';
import type { SeerrClient } from '../services/seerrClient.js';
import type { SystemService } from '../services/systemService.js';
import type { VpnService } from '../services/vpnService.js';
import type { TitleFactsStore } from '../store/titleFactsStore.js';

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

function handleSystemAction(
  work: (req: AuthenticatedRequest) => Promise<unknown>,
  fallbackMessage: string,
  errorStatus = 502
): RequestHandler {
  return async (req: AuthenticatedRequest, res) => {
    try {
      const payload = await work(req);
      res.json(payload ?? { ok: true });
    } catch (err) {
      res
        .status(errorStatus)
        .json({ error: err instanceof Error ? err.message : fallbackMessage });
    }
  };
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

  router.get(
    '/status',
    requireAdminOrMod,
    handleSystemAction(() => system.getStatus(), 'System check failed')
  );

  router.post(
    '/vpn/switch',
    requireAdmin,
    handleSystemAction(
      async () => ({ ok: true, vpnNode: (await vpn.switchNode()).vpnNode }),
      'VPN restart failed',
      500
    )
  );

  router.post(
    '/jellyfin/scan',
    requireAdmin,
    handleSystemAction(
      (req) => jellyfin.refreshLibrary(req.session!.jellyfinToken),
      'Jellyfin scan failed'
    )
  );

  router.post(
    '/prowlarr/sync',
    requireAdmin,
    handleSystemAction(() => arr.syncProwlarrIndexers(), 'Prowlarr sync failed')
  );

  router.post(
    '/seerr/seasons',
    requireAdmin,
    handleSystemAction(async () => {
      await seerr.useSonarrSeasons();
      facts?.clear();
    }, 'Could not change Seerr')
  );

  return router;
}
