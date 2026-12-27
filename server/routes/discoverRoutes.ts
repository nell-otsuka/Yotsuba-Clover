import { RequestHandler, Router } from 'express';
import type { AuthenticatedRequest } from '../middleware/auth.js';
import { AnimeDiscover, listAnimeGenres } from '../services/animeDiscover.js';
import type { AniListHistory } from '../services/anilistHistory.js';
import type { AniListStatus } from '../services/anilistProgress.js';
import type { JellyfinClient } from '../services/jellyfinClient.js';
import type {
  DiscoverMediaDto,
  DiscoverSortMode,
  DiscoverStatusFilter,
  DiscoverTab,
  SeerrClient,
  SortDirection,
} from '../services/seerrClient.js';
import { catalogMediaType, CatalogStore, tmdbMediaKey } from '../store/catalogStore.js';
import { LibraryUse, readLibraries } from '../services/mediaLibraries.js';

interface DiscoverRoutesDeps {
  seerr: SeerrClient;
  /** Finds anime by the genres and tags of AniList. */
  anime?: AnimeDiscover;
  history?: Pick<AniListHistory, 'listIds'>;
  jellyfin?: JellyfinClient;
  catalog?: CatalogStore;
  getLibraryUses?: () => Record<string, LibraryUse>;
  requireAdminOrMod: RequestHandler;
}

const LIST_STATUSES = new Set<unknown>([
  'CURRENT',
  'PLANNING',
  'COMPLETED',
  'PAUSED',
  'DROPPED',
  'REPEATING',
]);
const INSTALLED_KEYS_TTL_MS = 15_000;

export function createDiscoverRoutes({
  seerr,
  anime,
  history,
  jellyfin,
  catalog,
  getLibraryUses,
  requireAdminOrMod,
}: DiscoverRoutesDeps): Router {
  const router = Router();
  const installedKeyCache = new Map<string, { at: number; keys: Set<string> }>();

  async function loadLibraryKeys(req: AuthenticatedRequest): Promise<Set<string>> {
    const keys = new Set<string>();
    if (catalog) {
      for (const entry of catalog.list()) {
        if (entry.tmdbId > 0) {
          keys.add(tmdbMediaKey(catalogMediaType(entry.format), entry.tmdbId));
        }
      }
    }

    const session = req.session;
    if (jellyfin && session) {
      const cached = installedKeyCache.get(session.userId);
      if (cached && Date.now() - cached.at < INSTALLED_KEYS_TTL_MS) {
        for (const k of cached.keys) keys.add(k);
      } else {
        try {
          const views = await jellyfin.getUserViews(session.userId, session.jellyfinToken);
          const mediaViews = readLibraries(views, getLibraryUses?.());
          const fresh = new Set<string>();
          await Promise.all(
            mediaViews.map(async (view) => {
              const items = await jellyfin.getLibraryItems(
                session.userId,
                session.jellyfinToken,
                view.id,
                'ProviderIds'
              );
              for (const item of items) {
                const tmdbId = Number(item.ProviderIds?.Tmdb || 0);
                if (tmdbId > 0) {
                  fresh.add(tmdbMediaKey(item.Type === 'Movie' ? 'movie' : 'tv', tmdbId));
                }
              }
            })
          );
          installedKeyCache.set(session.userId, { at: Date.now(), keys: fresh });
          for (const k of fresh) keys.add(k);
        } catch {
          // Best effort: catalog keys still apply if Jellyfin is temporarily unreachable
        }
      }
    }

    return keys;
  }

  // Admin / Moderator live Seerr / TMDB Discover & Search
  router.get('/', requireAdminOrMod, async (req: AuthenticatedRequest, res) => {
    const tabRaw = String(req.query.tab || 'all');
    const q = String(req.query.q || '').trim();
    const genre = String(req.query.genre || '').trim();
    const sortRaw = String(req.query.sort || 'newest');
    const dirRaw = String(req.query.dir || '');
    const statusRaw = String(req.query.status || 'all');
    const season = String(req.query.season || '');
    const libraryRaw = String(req.query.library || 'all');
    const list = LIST_STATUSES.has(req.query.list) ? (req.query.list as AniListStatus) : undefined;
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
      let exclude: ((item: DiscoverMediaDto) => boolean) | undefined;
      if (libraryRaw === 'not-in-library') {
        const libraryKeys = await loadLibraryKeys(req);
        if (libraryKeys.size > 0) {
          exclude = (item) => {
            const mediaType =
              item.format === 'movie' || item.format === 'anime-movie' ? 'movie' : 'tv';
            return libraryKeys.has(tmdbMediaKey(mediaType, item.tmdbId));
          };
        }
      }

      // A search stays in the open tab
      const isHidden =
        tab === 'all'
          ? exclude
          : (item: DiscoverMediaDto) => item.category !== tab || Boolean(exclude?.(item));
      const ids =
        list && tab === 'anime'
          ? await history?.listIds(req.session!.userId, list)
          : undefined;
      const options = { genre, sort, dir, status, season, exclude, ids };
      const byAniList = tab === 'anime' && (ids || (genre && genre !== 'All') || (q && (season || status !== 'all')));
      const result =
        byAniList && anime
          ? await anime.list(page, q ? { ...options, query: q } : options)
          : q
            ? await seerr.search(q, page, isHidden, { tab, genre, status, season })
            : await seerr.discover(tab, page, options);
      res.json(tab === 'anime' ? { ...result, genres: listAnimeGenres(genre) } : result);
    } catch (err) {
      res
        .status(502)
        .json({ error: err instanceof Error ? err.message : 'Failed to load Discover' });
    }
  });

  return router;
}
