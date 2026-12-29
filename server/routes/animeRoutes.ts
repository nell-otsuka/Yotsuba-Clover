import { Router } from 'express';
import type { RequestHandler } from 'express';
import type { AuthenticatedRequest } from '../middleware/auth.js';
import type { AnimeIds } from '../services/animeIds.js';
import { reportAnime } from '../services/animeReport.js';
import type { JellyfinClient } from '../services/jellyfinClient.js';
import { loadLibraries } from '../services/libraryLoader.js';
import type { LibraryUse } from '../services/mediaLibraries.js';

interface AnimeRoutesDeps {
  jellyfin: JellyfinClient;
  animeIds: AnimeIds;
  getLibraryUses: () => Record<string, LibraryUse>;
  requireAdmin: RequestHandler;
}

export function createAnimeRoutes({ jellyfin, animeIds, getLibraryUses, requireAdmin }: AnimeRoutesDeps): Router {
  const router = Router();

  /** To look at before the library moves over to AniList. Changes nothing. */
  router.get('/report', requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const isAnime = ({ use }: { use: LibraryUse }) => use === 'anime';
      const libraries = await loadLibraries(jellyfin, req.session!, getLibraryUses(), isAnime);
      if (libraries.some((library) => library.isUnread)) throw new Error('Jellyfin does not answer');
      res.json(await reportAnime(libraries, animeIds));
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Jellyfin does not answer' });
    }
  });

  return router;
}
