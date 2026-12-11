import { RequestHandler, Router } from 'express';
import { SeerrClient } from '../services/seerrClient.js';

interface DiscoverRoutesDeps {
  seerr: SeerrClient;
  requireAdminOrMod: RequestHandler;
}

export function createDiscoverRoutes({
  seerr,
  requireAdminOrMod,
}: DiscoverRoutesDeps): Router {
  const router = Router();

  // Admin / Moderator live Seerr / TMDB Discover & Search
  router.get('/', requireAdminOrMod, async (req, res) => {
    const tabRaw = String(req.query.tab || 'all');
    const q = String(req.query.q || '').trim();
    const page = Math.max(1, Number(req.query.page) || 1);

    const tab: 'all' | 'anime' | 'movies' | 'tv' =
      tabRaw === 'anime' || tabRaw === 'movies' || tabRaw === 'tv' ? tabRaw : 'all';

    try {
      const items = q ? await seerr.search(q, page) : await seerr.discover(tab, page);
      res.json({ items });
    } catch (err) {
      res
        .status(502)
        .json({ error: err instanceof Error ? err.message : 'Failed to load Discover' });
    }
  });

  return router;
}
