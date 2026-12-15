import { RequestHandler, Router } from 'express';
import {
  DiscoverSortMode,
  DiscoverStatusFilter,
  DiscoverTab,
  SeerrClient,
  SortDirection,
} from '../services/seerrClient.js';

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
    const genre = String(req.query.genre || '').trim();
    const sortRaw = String(req.query.sort || 'newest');
    const dirRaw = String(req.query.dir || '');
    const statusRaw = String(req.query.status || 'all');
    const page = Math.max(1, Number(req.query.page) || 1);

    const tab: DiscoverTab =
      tabRaw === 'anime' || tabRaw === 'movies' || tabRaw === 'tv' ? tabRaw : 'all';
    const sort: DiscoverSortMode =
      sortRaw === 'popular' || sortRaw === 'rating' ? sortRaw : 'newest';
    const dir: SortDirection | undefined =
      dirRaw === 'asc' || dirRaw === 'desc' ? dirRaw : undefined;
    const status: DiscoverStatusFilter =
      statusRaw === 'upcoming' || statusRaw === 'releasing' || statusRaw === 'finished'
        ? statusRaw
        : 'all';

    try {
      const result = q
        ? await seerr.search(q, page)
        : await seerr.discover(tab, page, { genre, sort, dir, status });
      res.json(result);
    } catch (err) {
      res
        .status(502)
        .json({ error: err instanceof Error ? err.message : 'Failed to load Discover' });
    }
  });

  return router;
}
