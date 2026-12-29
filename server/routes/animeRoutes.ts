import { Router } from 'express';
import type { RequestHandler } from 'express';
import type { AuthenticatedRequest } from '../middleware/auth.js';
import type { AnimeLibrary } from '../services/animeLibrary.js';
import type { AnimeIds } from '../services/animeIds.js';
import { type AnimeLinks, isTitleKey } from '../services/animeLinks.js';
import { reportAnime } from '../services/animeReport.js';
import type { AnimeSeries } from '../services/animeSeries.js';
import type { JellyfinClient } from '../services/jellyfinClient.js';
import { loadAnimeLibraries } from '../services/libraryLoader.js';
import type { LibraryUse } from '../services/mediaLibraries.js';
import type { SeerrClient } from '../services/seerrClient.js';

interface AnimeRoutesDeps {
  jellyfin: JellyfinClient;
  animeIds: AnimeIds;
  animeSeries: AnimeSeries;
  links: Pick<AnimeLinks, 'get' | 'pick'>;
  library: Pick<AnimeLibrary, 'listRecommended'>;
  seerr: Pick<SeerrClient, 'search'>;
  getLibraryUses: () => Record<string, LibraryUse>;
  requireAuth: RequestHandler;
  requireAdmin: RequestHandler;
}

export function createAnimeRoutes(deps: AnimeRoutesDeps): Router {
  const { jellyfin, animeIds, animeSeries, links, library, seerr, getLibraryUses, requireAuth, requireAdmin } = deps;
  const router = Router();

  /** To look at before the library moves over to AniList. Changes nothing. */
  router.get('/report', requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const libraries = await loadAnimeLibraries(jellyfin, req.session!, getLibraryUses());
      res.json(await reportAnime(libraries, animeIds, animeSeries));
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Jellyfin does not answer' });
    }
  });

  /** Titles on TMDB, to link an entry to one of them. */
  router.get('/titles', requireAdmin, async (req, res) => {
    const query = typeof req.query.query === 'string' ? req.query.query.trim() : '';
    if (!query) {
      res.json({ titles: [] });
      return;
    }
    try {
      const { items } = await seerr.search(query);
      const titles = items.map(({ tmdbId, format, title, year, poster }) => {
        const isMovie = format === 'movie' || format === 'anime-movie';
        return { key: `${isMovie ? 'movie' : 'tv'}:${tmdbId}`, isMovie, title, year, poster };
      });
      res.json({ titles });
    } catch {
      res.status(502).json({ error: 'Seerr does not answer' });
    }
  });

  router.get('/:id/recommended', requireAuth, async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'This is not an anime' });
      return;
    }
    try {
      res.json({ titles: await library.listRecommended(id) });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'AniList does not answer' });
    }
  });

  router.get('/:id/link', requireAdmin, (req, res) => {
    res.json({ link: links.get(Number(req.params.id)) });
  });

  /** Null takes back what an admin picked. */
  router.put('/:id/link', requireAdmin, (req, res) => {
    const id = Number(req.params.id);
    const { key } = (req.body ?? {}) as { key?: unknown };
    if (!Number.isInteger(id) || id <= 0 || (key !== null && !isTitleKey(key))) {
      res.status(400).json({ error: 'Pick a title from TMDB' });
      return;
    }
    links.pick(id, key);
    res.json({ link: links.get(id) });
  });

  return router;
}
