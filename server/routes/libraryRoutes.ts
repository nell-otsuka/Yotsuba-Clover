import { type Request, type RequestHandler, type Response, Router } from 'express';
import { type AuthenticatedRequest, SESSION_COOKIE } from '../middleware/auth.js';
import type { AniListHistory } from '../services/anilistHistory.js';
import { loadAnimeCard } from '../services/animeCardDetail.js';
import type { AnimeIds } from '../services/animeIds.js';
import type { AnimeLibrary } from '../services/animeLibrary.js';
import type { AnimeLinks } from '../services/animeLinks.js';
import type { ArrClient } from '../services/arrClient.js';
import {
  type ExternalArtworkFetcher,
  findTitleArtwork,
  searchArtwork,
} from '../services/artworkFinder.js';
import {
  createCustomArtworkSyncer,
  listJellyfinRemoteImages,
  resolveCustomArtworkFile,
  saveCustomArtwork,
} from '../services/artworkHandlers.js';
import {
  type JellyfinClient,
  JellyfinError,
  resolveWatchThresholds,
} from '../services/jellyfinClient.js';
import { createAddedDateSyncer, loadUnifiedLibrary } from '../services/libraryCatalog.js';
import { loadJellyfinItemDetail, loadTmdbMediaDetail } from '../services/libraryDetail.js';
import {
  cleanJellyfinTitle,
  mapJellyfinItem,
  removeCatalogEntry,
  upsertCatalogEntry,
} from '../services/libraryItemMapper.js';
import type { LibraryUse } from '../services/mediaLibraries.js';
import type { MissingEpisodes } from '../services/missingEpisodes.js';
import { RelatedTitles } from '../services/relatedTitles.js';
import {
  createSafeImageLookup,
  fetchImageBuffer,
  isBlockedRemoteImageIp,
  safeImageType,
  withProviders,
} from '../services/remoteArtwork.js';
import { readRewatchChoice } from '../services/rewatchBegin.js';
import type { Rewatches } from '../services/rewatches.js';
import type { SeerrClient } from '../services/seerrClient.js';
import type { ServiceKeyLoader } from '../services/serviceKeyLoader.js';
import { TrailerFinder } from '../services/trailers.js';
import type { MarkChoice, WatchMarks } from '../services/watchMarks.js';
import { readSavedWatchState } from '../services/watchState.js';
import type { AddedDateMediaType, AddedDateStore } from '../store/addedDateStore.js';
import type { AnimeGenreStore } from '../store/animeGenreStore.js';
import type { ArtworkSlot, ArtworkStore } from '../store/artworkStore.js';
import type { CatalogMediaEntry, CatalogStore } from '../store/catalogStore.js';
import type { SessionStore } from '../store/sessionStore.js';
import type { TitleFactsStore } from '../store/titleFactsStore.js';
import type { UserProfileStore } from '../store/userProfileStore.js';

export {
  cleanJellyfinTitle,
  createSafeImageLookup,
  fetchImageBuffer,
  isBlockedRemoteImageIp,
  mapJellyfinItem,
};

interface LibraryRoutesDeps {
  jellyfin: JellyfinClient;
  catalog: CatalogStore;
  artwork?: ArtworkStore;
  externalArtwork?: ExternalArtworkFetcher;
  addedDates?: AddedDateStore;
  facts?: TitleFactsStore;
  history?: AniListHistory;
  rewatches?: Rewatches;
  marks?: WatchMarks;
  profiles?: Pick<UserProfileStore, 'getLeftTitles' | 'leaveTitle'>;
  missing?: MissingEpisodes;
  sessions?: SessionStore;
  seerr: SeerrClient;
  animeIds?: AnimeIds;
  anime?: AnimeLibrary;
  links?: AnimeLinks;
  genres?: AnimeGenreStore;
  arr?: ArrClient;
  canDiscover?: (session: { userId: string; isAdmin: boolean }) => boolean;
  keyLoader?: ServiceKeyLoader;
  getLibraryUses?: () => Record<string, LibraryUse>;
  isReplacementActive?: (mediaType: AddedDateMediaType, tmdbId: number) => boolean;
  requireAuth: RequestHandler;
  requireAdmin: RequestHandler;
}

type ErrorSender = (req: AuthenticatedRequest, res: Response, err: unknown, fallback: string) => void;
type SeenChanger = (
  req: AuthenticatedRequest,
  res: Response,
  failure: string,
  change: (itemId: string) => Promise<boolean | object | null>
) => Promise<void>;

function parseTmdbTarget(req: Request, res: Response, requireInteger: boolean) {
  const mediaType: 'movie' | 'tv' = req.params.mediaType === 'movie' ? 'movie' : 'tv';
  const tmdbId = Number(req.params.tmdbId);
  const valid = requireInteger
    ? Number.isInteger(tmdbId) && tmdbId > 0
    : Number.isFinite(tmdbId) && tmdbId > 0;
  if (!valid) {
    res.status(400).json({ error: 'Valid tmdbId required' });
    return null;
  }
  return { mediaType, tmdbId };
}

function sendErrorMessage(res: Response, err: unknown, fallback: string): void {
  res.status(502).json({ error: err instanceof Error ? err.message : fallback });
}

function createJellyfinErrorSender(sessions?: SessionStore): ErrorSender {
  return (req, res, err, fallback) => {
    if (err instanceof JellyfinError && err.status === 401) {
      if (req.session?.sessionId) {
        try { sessions?.revoke(req.session.sessionId); } catch { /* still clear cookie */ }
      }
      res.clearCookie(SESSION_COOKIE, { path: '/' });
      res.status(401).json({ error: 'Not authenticated' });
      return;
    }
    if (err instanceof JellyfinError && (err.status === 403 || err.status === 404)) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    sendErrorMessage(res, err, fallback);
  };
}

function createSeenChanger(deps: LibraryRoutesDeps, sendError: ErrorSender): SeenChanger {
  return async (req, res, failure, change) => {
    const { userId, jellyfinToken } = req.session!;
    const itemId = String(req.params.jellyfinId);
    try {
      const changed = await change(itemId);
      if (!changed) {
        res.status(400).json({ error: 'Nothing of this is installed' });
        return;
      }
      const thresholds = await resolveWatchThresholds(deps.jellyfin, deps.keyLoader, jellyfinToken);
      res.json({
        ...(typeof changed === 'object' ? changed : {}),
        saved: await readSavedWatchState(deps.jellyfin, userId, jellyfinToken, itemId, {
          thresholds, rewatches: deps.rewatches, missing: deps.missing,
          readCards: deps.anime?.createStateReader(userId, (id) => deps.facts?.getEpisodes(id)),
        }),
      });
    } catch (err) {
      sendError(req, res, err, failure);
    }
  };
}

function registerArtworkReadRoutes(router: Router, deps: LibraryRoutesDeps): void {
  router.get('/custom-artwork/:mediaType/:tmdbId/:imageType', deps.requireAuth, (req, res) => {
    const result = resolveCustomArtworkFile(
      deps.artwork,
      String(req.params.mediaType),
      String(req.params.tmdbId),
      String(req.params.imageType)
    );
    if (result.status !== 200) { res.status(result.status).end(); return; }
    res.setHeader('Content-Type', result.contentType);
    res.setHeader('Cache-Control', 'private, max-age=86400, stale-while-revalidate=604800');
    res.sendFile(result.filePath);
  });

  router.get('/image/:itemId/:imageType', deps.requireAuth, async (req, res) => {
    const maxWidth = Math.min(1920, Math.max(120, Number(req.query.w) || 800));
    try {
      const upstream = await deps.jellyfin.fetchItemImage(
        String(req.params.itemId),
        String(req.params.imageType),
        maxWidth
      );
      if (!upstream.ok) {
        void upstream.body?.cancel().catch(() => {});
        res.status(upstream.status >= 500 ? 502 : 404).end();
        return;
      }
      const type = safeImageType(upstream.headers.get('content-type'));
      if (!type) {
        void upstream.body?.cancel().catch(() => {});
        res.status(404).end();
        return;
      }
      res.setHeader('Content-Type', type);
      res.setHeader('Cache-Control', 'private, max-age=86400, stale-while-revalidate=604800');
      res.send(Buffer.from(await upstream.arrayBuffer()));
    } catch {
      res.status(502).end();
    }
  });
}

function registerArtworkAdminRoutes(router: Router, deps: LibraryRoutesDeps): void {
  const slotOf = (raw: unknown): ArtworkSlot => (raw === 'Backdrop' ? 'Backdrop' : 'Primary');

  router.get('/tmdb/:mediaType/:tmdbId/remote-images', deps.requireAdmin, async (req: AuthenticatedRequest, res) => {
    const target = parseTmdbTarget(req, res, false);
    if (!target) return;
    const title = typeof req.query.title === 'string' ? req.query.title.trim() : '';
    try {
      const images = await findTitleArtwork(
        { jellyfin: deps.jellyfin, seerr: deps.seerr, external: deps.externalArtwork },
        req.session!.jellyfinToken,
        { mediaType: target.mediaType, tmdbId: target.tmdbId, name: title },
        slotOf(req.query.type)
      );
      res.json(withProviders(images));
    } catch (err) {
      sendErrorMessage(res, err, 'Failed to load remote artwork');
    }
  });

  router.get('/artwork-search', deps.requireAdmin, async (req: AuthenticatedRequest, res) => {
    const name = typeof req.query.query === 'string' ? req.query.query.trim().slice(0, 200) : '';
    if (!name) { res.status(400).json({ error: 'Type a title to search for' }); return; }
    try {
      const images = await searchArtwork(
        { jellyfin: deps.jellyfin, seerr: deps.seerr, external: deps.externalArtwork },
        req.session!.jellyfinToken,
        name,
        slotOf(req.query.type)
      );
      res.json(withProviders(images));
    } catch (err) {
      sendErrorMessage(res, err, 'Failed to load remote artwork');
    }
  });

  router.post('/artwork', deps.requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const result = await saveCustomArtwork(deps, req.session!, req.body || {});
      if (!result.ok) { res.status(result.status).json({ error: result.error }); return; }
      res.json({ poster: result.poster, backdrop: result.backdrop, artworkBytes: result.artworkBytes });
    } catch (err) {
      sendErrorMessage(res, err, 'Failed to update artwork');
    }
  });

  router.get('/:jellyfinId/remote-images', deps.requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      res.json(
        await listJellyfinRemoteImages(
          deps.jellyfin,
          req.session!.jellyfinToken,
          String(req.params.jellyfinId),
          slotOf(req.query.type),
          req.session!.userId,
          deps.externalArtwork
        )
      );
    } catch (err) {
      sendErrorMessage(res, err, 'Failed to load remote artwork');
    }
  });
}

function registerCatalogRoutes(router: Router, deps: LibraryRoutesDeps, sendError: ErrorSender): void {
  const syncers = {
    syncAddedDate: createAddedDateSyncer(deps),
    syncCustomArtwork: createCustomArtworkSyncer(deps.artwork, deps.jellyfin),
  };

  router.get('/', deps.requireAuth, async (req: AuthenticatedRequest, res) => {
    try { res.json(await loadUnifiedLibrary(deps, req.session!, syncers)); }
    catch (err) { sendError(req, res, err, 'Could not load library'); }
  });

  router.post('/catalog', deps.requireAdmin, (req, res) => {
    const item = upsertCatalogEntry(deps.catalog, deps.artwork, (req.body || {}) as Partial<CatalogMediaEntry>);
    if (!item) { res.status(400).json({ error: 'Missing required catalog item fields' }); return; }
    res.status(201).json({ item });
  });

  router.delete('/catalog/:id', deps.requireAdmin, (req, res) => {
    const mediaTypeParam =
      req.query.mediaType === 'movie' ? 'movie' : req.query.mediaType === 'tv' ? 'tv' : undefined;
    removeCatalogEntry(deps.catalog, deps.artwork, String(req.params.id), mediaTypeParam, Number(req.query.tmdbId) || 0);
    res.json({ ok: true });
  });
}

function registerWatchStateRoutes(
  router: Router,
  deps: LibraryRoutesDeps,
  sendError: ErrorSender,
  changeSeen: SeenChanger
): void {
  router.get('/anime/:entryId', deps.requireAuth, async (req: AuthenticatedRequest, res) => {
    const { anime, links } = deps;
    const own = typeof req.query.jellyfinId === 'string' ? req.query.jellyfinId : undefined;
    try {
      const card = anime && links && await loadAnimeCard({ ...deps, anime, links }, req.session!, Number(req.params.entryId), own);
      if (card) res.json(card);
      else res.status(502).json({ error: 'AniList does not answer' });
    } catch (err) { sendError(req, res, err, 'Failed to load item detail'); }
  });

  router.get('/:jellyfinId/detail', deps.requireAuth, async (req: AuthenticatedRequest, res) => {
    try { res.json(await loadJellyfinItemDetail(deps, req.session!, String(req.params.jellyfinId))); }
    catch (err) { sendError(req, res, err, 'Failed to load item detail'); }
  });

  router.put('/:jellyfinId/rewatch', deps.requireAuth, async (req: AuthenticatedRequest, res) => {
    const choice = readRewatchChoice(req.body);
    if (!choice) { res.status(400).json({ error: 'Invalid seasons' }); return; }
    await changeSeen(req, res, 'Could not start the rewatch', (itemId) =>
      deps.rewatches!.start(req.session!, itemId, choice)
    );
  });

  router.delete('/:jellyfinId/rewatch', deps.requireAuth, async (req: AuthenticatedRequest, res) => {
    await changeSeen(req, res, 'Could not stop the rewatch', async (itemId) => {
      await deps.rewatches!.stop(req.session!, itemId, Number(req.query.entryId) || undefined);
      return true;
    });
  });

  router.put('/:jellyfinId/watched', deps.requireAuth, async (req: AuthenticatedRequest, res) => {
    const { watched, season, episodes } = (req.body || {}) as Partial<MarkChoice>;
    const isValid =
      typeof watched === 'boolean' &&
      (season === undefined || Number.isInteger(season)) &&
      (episodes === undefined ||
        (Array.isArray(episodes) &&
          episodes.length > 0 &&
          episodes.every((ep) => Number.isInteger(ep?.season) && Number.isInteger(ep?.number))));
    if (!isValid) { res.status(400).json({ error: 'Invalid episodes' }); return; }
    await changeSeen(req, res, 'Could not save the mark', (itemId) =>
      deps.marks!.mark(req.session!, itemId, { watched, season, episodes })
    );
  });

  router.delete('/:jellyfinId/continue', deps.requireAuth, (req: AuthenticatedRequest, res) => {
    deps.profiles!.leaveTitle(req.session!.userId, String(req.params.jellyfinId));
    res.json({ ok: true });
  });
}

function registerMetadataRoutes(router: Router, deps: LibraryRoutesDeps): void {
  const trailers = new TrailerFinder(deps.seerr);
  const related = deps.animeIds && new RelatedTitles(deps.seerr, deps.animeIds);

  router.get('/tmdb/:mediaType/:tmdbId', deps.requireAuth, async (req: AuthenticatedRequest, res) => {
    const target = parseTmdbTarget(req, res, false);
    if (!target) return;
    try {
      const detail = await loadTmdbMediaDetail(deps, req.session!.userId, target.mediaType, target.tmdbId);
      if (!detail) { res.status(404).json({ error: 'TMDB metadata not found' }); return; }
      res.json(detail);
    } catch (err) {
      sendErrorMessage(res, err, 'Failed to load TMDB detail');
    }
  });

  router.get('/trailers/:mediaType/:tmdbId', deps.requireAuth, async (req, res) => {
    const target = parseTmdbTarget(req, res, true);
    if (!target) return;
    try { res.json({ trailers: await trailers.list(target.mediaType, target.tmdbId) }); }
    catch (err) { sendErrorMessage(res, err, 'Failed to load trailers'); }
  });

  router.get('/related/:mediaType/:tmdbId', deps.requireAuth, async (req: AuthenticatedRequest, res) => {
    const target = parseTmdbTarget(req, res, true);
    if (!target) return;
    try {
      const titles = (await related?.list(target.mediaType, target.tmdbId)) ?? [];
      const seesAll = Boolean(req.session && deps.canDiscover?.(req.session));
      res.json({ titles: seesAll ? titles : titles.map(({ key }) => ({ key })) });
    } catch (err) {
      sendErrorMessage(res, err, 'Failed to load related titles');
    }
  });
}

export function createLibraryRoutes(deps: LibraryRoutesDeps): Router {
  const router = Router();
  const sendError = createJellyfinErrorSender(deps.sessions);
  const changeSeen = createSeenChanger(deps, sendError);

  registerArtworkReadRoutes(router, deps);
  registerCatalogRoutes(router, deps, sendError);
  registerWatchStateRoutes(router, deps, sendError, changeSeen);
  registerArtworkAdminRoutes(router, deps);
  registerMetadataRoutes(router, deps);

  return router;
}
