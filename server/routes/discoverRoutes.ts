import { Router } from 'express';
import type { RequestHandler } from 'express';
import type { AuthenticatedRequest } from '../middleware/auth.js';
import {
  executeDiscoverQuery,
  LibraryKeyCache,
  parseDiscoverQuery,
} from '../services/discoverQuery.js';
import type { DiscoverQueryDeps } from '../services/discoverQuery.js';

interface DiscoverRoutesDeps extends DiscoverQueryDeps {
  requireAdminOrMod: RequestHandler;
}

export function createDiscoverRoutes(deps: DiscoverRoutesDeps): Router {
  const router = Router();
  const keyCache = new LibraryKeyCache(deps.jellyfin, deps.catalog, deps.getLibraryUses);

  // Admin / Moderator live Seerr / TMDB Discover & Search
  router.get('/', deps.requireAdminOrMod, async (req: AuthenticatedRequest, res) => {
    try {
      const query = parseDiscoverQuery(req.query as Record<string, unknown>);
      const payload = await executeDiscoverQuery(deps, keyCache, query, req.session!);
      res.json(payload);
    } catch (err) {
      res
        .status(502)
        .json({ error: err instanceof Error ? err.message : 'Failed to load Discover' });
    }
  });

  /** The title on TMDB that an AniList entry belongs to. Null when nobody knows. */
  router.get('/anime/:id/title', deps.requireAdminOrMod, async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'This is not an anime' });
      return;
    }
    try {
      res.json({ titleKey: await deps.anime.findTitle(id) });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'AniList does not answer' });
    }
  });

  return router;
}
