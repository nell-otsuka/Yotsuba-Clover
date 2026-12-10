import { RequestHandler, Router } from 'express';
import { SeerrClient } from '../services/seerrClient.js';

interface DiscoverRoutesDeps {
  seerr: SeerrClient;
  requireAdmin: RequestHandler;
  requireAdminOrMod: RequestHandler;
}

export function createDiscoverRoutes({
  seerr,
  requireAdmin,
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

  // Admin-only 1-click Request / Queue via Seerr -> Sonarr/Radarr
  router.post('/request', requireAdmin, async (req, res) => {
    const { tmdbId, format, seasons } = req.body as {
      tmdbId?: number;
      format?: string;
      seasons?: number[];
    };
    if (!tmdbId || !format) {
      res.status(400).json({ error: 'tmdbId and format are required' });
      return;
    }

    const isMovie = format === 'movie' || format === 'anime-movie';
    try {
      await seerr.requestMedia({
        tmdbId: Number(tmdbId),
        mediaType: isMovie ? 'movie' : 'tv',
        isAnime: format.startsWith('anime'),
        seasons,
      });
      res.json({ ok: true });
    } catch (err) {
      res
        .status(502)
        .json({ error: err instanceof Error ? err.message : 'Seerr request failed' });
    }
  });

  return router;
}
