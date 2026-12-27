import { Request, RequestHandler, Response, Router } from 'express';
import { isMovieFormat } from '../services/arrRequest.js';
import type { BazarrClient } from '../services/bazarrClient.js';
import type { DownloadRemover } from '../services/downloadRemover.js';
import type { ArrTitles, DownloadTarget } from '../services/downloads/arrTitles.js';
import {
  AlreadyRunningError,
  DownloadManager,
  DownloadNotFoundError,
  ReleaseNotFoundError,
  sharesEpisodes,
} from '../services/downloads/downloadManager.js';
import type { DownloadOverviewReader, DownloadView } from '../services/downloads/downloadOverview.js';
import type { SeasonChoice } from '../services/downloads/releaseReader.js';
import { KeptTitle, keepTitle } from '../services/keptTitle.js';
import type { SeerrClient } from '../services/seerrClient.js';
import type { AddedDateStore } from '../store/addedDateStore.js';
import type { ArtworkStore } from '../store/artworkStore.js';
import type { CatalogStore } from '../store/catalogStore.js';
import type { DownloadPick } from '../store/downloadStore.js';
import type { SubtitleVisibilityStore } from '../store/subtitleVisibilityStore.js';

/** A long season with a release for each episode. */
const MAX_PICKS = 60;
const VALID_FORMATS = new Set(['movie', 'anime-movie', 'tv', 'anime-series']);

class BadRequestError extends Error {}
class NotFoundError extends Error {}

interface DownloadsRoutesDeps {
  manager: DownloadManager;
  overview: DownloadOverviewReader;
  remover: DownloadRemover;
  titles: ArrTitles;
  bazarr: BazarrClient;
  catalog: CatalogStore;
  artwork?: ArtworkStore;
  addedDates?: AddedDateStore;
  subtitleVisibility?: SubtitleVisibilityStore;
  getMediaItemIds?: (query: {
    tmdbId: number;
    mediaType: 'movie' | 'tv';
    season?: number | null;
    episodes?: number[];
  }) => Promise<string[]>;
  preserveMovieAddedAt?: (tmdbId: number) => Promise<void>;
  seerr: SeerrClient;
  requireAdmin: RequestHandler;
  requireAdminOrMod: RequestHandler;
}

function readTarget(values: Record<string, unknown>): DownloadTarget {
  const format = values.format === undefined ? 'movie' : String(values.format);
  if (!VALID_FORMATS.has(format)) {
    throw new BadRequestError('Invalid media format');
  }
  const tmdbId = Number(values.tmdbId);
  return {
    tmdbId: Number.isInteger(tmdbId) && tmdbId > 0 ? tmdbId : 0,
    format,
    title: String(values.title || ''),
    poster: values.poster ? String(values.poster) : undefined,
    folder: values.folder ? String(values.folder) : undefined,
  };
}

/** Null for movies, 0 for specials, undefined when a series comes without a valid season. */
function readSeason(target: DownloadTarget, value: unknown): SeasonChoice | undefined {
  if (isMovieFormat(target.format)) return null;
  if (value == null || value === '') return undefined;
  if (value === 'all') return value;
  const season = Number(value);
  return Number.isInteger(season) && season >= 0 ? season : undefined;
}

function readNumbers(values: unknown[]): number[] {
  const numbers = values.map(Number);
  if (numbers.length === 0 || !numbers.every((n) => Number.isInteger(n) && n > 0)) {
    throw new BadRequestError('Choose the episodes first');
  }
  return [...new Set(numbers)].sort((a, b) => a - b);
}

/** Specials are found by their own names, so the search has to know which ones. */
function readSpecials(season: SeasonChoice | undefined, value: unknown): number[] | undefined {
  return season === 0 ? readNumbers(String(value ?? '').split(',')) : undefined;
}

function readPicks(season: SeasonChoice, value: unknown): DownloadPick[] {
  const picks = Array.isArray(value) ? (value as unknown[]) : [];
  if (picks.length === 0) throw new BadRequestError('Pick a release first');
  // Only episodes of one season can come from several releases
  if (picks.length > (typeof season === 'number' ? MAX_PICKS : 1)) {
    throw new BadRequestError('Too many releases at once');
  }
  return picks.map((pick) => {
    const { releaseId, episodes } = (pick ?? {}) as Record<string, unknown>;
    if (!releaseId || typeof releaseId !== 'string') {
      throw new BadRequestError('Pick a release first');
    }
    const all = typeof season !== 'number' || (season > 0 && episodes == null);
    return { releaseId, episodes: all ? null : readNumbers(Array.isArray(episodes) ? episodes : []) };
  });
}

function readKept(value: unknown): KeptTitle | undefined {
  const kept = value as KeptTitle | undefined;
  return kept?.id && kept.title ? kept : undefined;
}

function answer(work: (req: Request) => Promise<unknown>): RequestHandler {
  return async (req, res) => {
    try {
      res.json((await work(req)) ?? { ok: true });
    } catch (err) {
      sendError(res, err);
    }
  };
}

function sendError(res: Response, err: unknown): void {
  let status = 502;
  if (err instanceof BadRequestError) status = 400;
  else if (
    err instanceof NotFoundError ||
    err instanceof DownloadNotFoundError ||
    err instanceof ReleaseNotFoundError
  ) {
    status = 404;
  } else if (err instanceof AlreadyRunningError) {
    status = 409;
  }
  res.status(status).json({ error: err instanceof Error ? err.message : 'Something went wrong' });
}

export function createDownloadsRoutes({
  manager,
  overview,
  remover,
  titles,
  bazarr,
  catalog,
  artwork,
  addedDates,
  subtitleVisibility,
  getMediaItemIds,
  preserveMovieAddedAt,
  seerr,
  requireAdmin,
  requireAdminOrMod,
}: DownloadsRoutesDeps): Router {
  const router = Router();

  const lookupRemovedItemIds = async (
    target: DownloadTarget,
    season?: number | null,
    episodes?: number[] | null
  ): Promise<string[]> => {
    if (!subtitleVisibility || !getMediaItemIds) return [];
    try {
      const mediaType = isMovieFormat(target.format) ? 'movie' : 'tv';
      return await getMediaItemIds({
        tmdbId: target.tmdbId,
        mediaType,
        season,
        episodes: episodes ?? undefined,
      });
    } catch {
      return [];
    }
  };

  /** Downloads that Sonarr or Radarr started are only known from their own list. */
  const findOther = async (id: string): Promise<DownloadView> => {
    const { downloads } = await overview.read();
    const found = downloads.find((d) => d.id === id);
    if (!found) throw new NotFoundError('This download no longer exists');
    return found;
  };

  router.get('/', requireAdminOrMod, answer(() => overview.read()));

  router.get(
    '/recent',
    requireAdminOrMod,
    answer(async () => ({ items: await overview.readRecent() }))
  );

  /** Sends the results so far, one line of JSON for each update. */
  router.get('/releases', requireAdminOrMod, async (req, res) => {
    let target: DownloadTarget;
    let season: SeasonChoice | undefined;
    let specials: number[] | undefined;
    try {
      target = readTarget(req.query);
      season = readSeason(target, req.query.season);
      if (target.tmdbId <= 0 || season === undefined) {
        throw new BadRequestError('Choose a title and a season');
      }
      specials = readSpecials(season, req.query.episodes);
    } catch (err) {
      sendError(res, err);
      return;
    }
    const controller = new AbortController();
    res.on('close', () => controller.abort());
    res.set({ 'Content-Type': 'application/x-ndjson', 'Cache-Control': 'no-store' });
    res.flushHeaders();
    const send = (update: object) => {
      if (!controller.signal.aborted) res.write(`${JSON.stringify(update)}\n`);
    };
    try {
      const result = await manager.searchReleases(target, season, {
        signal: controller.signal,
        fresh: req.query.fresh === '1',
        specials,
        onUpdate: send,
      });
      send(result);
    } catch (err) {
      send({ error: err instanceof Error ? err.message : 'The search failed' });
    }
    res.end();
  });

  /** The episodes inside a release. Opening it can take a moment when it is a magnet link. */
  router.get('/releases/contents', requireAdmin, async (req, res) => {
    const controller = new AbortController();
    res.on('close', () => controller.abort());
    await answer(async ({ query }) => {
      const target = readTarget(query);
      const season = readSeason(target, query.season);
      if (target.tmdbId <= 0 || typeof season !== 'number') {
        throw new BadRequestError('Choose a title and a season');
      }
      return manager.readContents(target, season, String(query.releaseId ?? ''), controller.signal);
    })(req, res, () => undefined);
  });

  router.post(
    '/',
    requireAdmin,
    answer(async ({ body }) => {
      const target = readTarget(body);
      const season = readSeason(target, body.season);
      if (target.tmdbId <= 0 || season === undefined) {
        throw new BadRequestError('Choose a title and a season');
      }
      const picks = readPicks(season, body.picks);
      const episodes = manager.episodesOf(picks, season);

      // Downloads of other episodes of the same season keep going
      const { downloads } = await overview.read();
      const others = downloads.filter(
        (d) =>
          d.startedBy !== 'app' &&
          d.tmdbId === target.tmdbId &&
          isMovieFormat(d.format) === isMovieFormat(target.format) &&
          (d.season === season || (season === 'all' && d.season !== null)) &&
          !['ready', 'failed'].includes(d.step) &&
          sharesEpisodes(listEpisodes(d), episodes)
      );
      if (others.length > 0 && !body.replace) {
        throw new AlreadyRunningError('This is already downloading');
      }
      if (isMovieFormat(target.format) && preserveMovieAddedAt) {
        await preserveMovieAddedAt(target.tmdbId).catch(() => {});
      }
      // What is there already only goes once the new release is checked
      await manager.start(target, season, picks, {
        replacing: Boolean(body.replacing),
        replace: Boolean(body.replace),
        endsOthers: others.map(toRunning),
        kept: readKept(body.keepInCatalog),
      });
    })
  );

  router.post(
    '/:id/retry',
    requireAdmin,
    answer(({ params }) => manager.retry(String(params.id)))
  );

  router.post(
    '/:id/cancel',
    requireAdmin,
    answer(async ({ params }) => {
      const id = String(params.id);
      const own = manager.list().find((r) => r.id === id);
      if (own) {
        await manager.cancel(id);
        const source = isMovieFormat(own.target.format) ? 'radarr' : 'sonarr';
        if (own.kept && !(await titles.findExisting(source, own.target.tmdbId))) {
          await keepTitle(catalog, seerr, own.kept, artwork);
        }
        return;
      }
      const other = await findOther(id);
      await remover.cancel(other, toRunning(other));
    })
  );

  router.post(
    '/:id/subtitles',
    requireAdmin,
    answer(async ({ params }) => manager.searchSubtitles(String(params.id)))
  );

  router.delete(
    '/:id',
    requireAdmin,
    answer(async ({ params }) => manager.dismiss(String(params.id)))
  );

  router.post(
    '/subtitles',
    requireAdmin,
    answer(async ({ body }) => {
      const target = readTarget(body);
      if (target.tmdbId <= 0) throw new BadRequestError('Choose a valid title');
      const source = isMovieFormat(target.format) ? 'radarr' : 'sonarr';
      const found = await titles.findExisting(source, target.tmdbId);
      if (!found) throw new NotFoundError('This title is not in the library');
      await bazarr.searchMissing(source, found.id);
    })
  );

  router.post(
    '/subtitles/replace',
    requireAdmin,
    answer(async ({ body }) => {
      const target = readTarget(body);
      if (target.tmdbId <= 0) throw new BadRequestError('Choose a valid title');
      const source = isMovieFormat(target.format) ? 'radarr' : 'sonarr';
      const found = await titles.findExisting(source, target.tmdbId);
      if (!found) throw new NotFoundError('This title is not in the library');
      const season = Number(body.season);
      const episode = Number(body.episode);
      const isEpisode =
        source === 'sonarr' &&
        Number.isInteger(season) &&
        season >= 0 &&
        body.season != null &&
        body.season !== '' &&
        Number.isInteger(episode) &&
        episode >= 0;
      if (source === 'sonarr' && !isEpisode) throw new BadRequestError('Choose an episode first');
      const replaced = await bazarr.replaceSubtitle(
        source,
        found.id,
        isEpisode ? { season, episode } : undefined
      );
      return { ok: true, replaced };
    })
  );

  router.post(
    '/free',
    requireAdmin,
    answer(async ({ body }) => {
      const target = readTarget(body);
      if (target.tmdbId <= 0) throw new BadRequestError('Choose a valid title');
      let season: number | undefined;
      if (body.season != null) {
        const parsed = body.season === '' ? NaN : Number(body.season);
        if (!Number.isInteger(parsed) || parsed < 0) {
          throw new BadRequestError('Choose a valid season');
        }
        if (isMovieFormat(target.format)) {
          throw new BadRequestError('Movies do not have seasons');
        }
        season = parsed;
      }
      const kept = readKept(body.keepInCatalog);
      const mediaType = isMovieFormat(target.format) ? 'movie' : 'tv';
      const removedItemIds = await lookupRemovedItemIds(target, season);
      await manager.forget(target, season);
      if (season === undefined) {
        await remover.deleteTitle(target);
        if (isMovieFormat(target.format)) {
          addedDates?.remove('movie', target.tmdbId);
        }
        if (!kept) {
          artwork?.remove(mediaType, target.tmdbId);
          catalog.removeByTmdb(target.tmdbId, mediaType);
        }
      } else {
        await remover.deleteSeason(target, season);
      }
      if (removedItemIds.length > 0) subtitleVisibility?.removeItems(removedItemIds);
      if (!kept) return { ok: true };
      const { poster, backdrop, artworkBytes } = await keepTitle(catalog, seerr, kept, artwork);
      return { ok: true, poster, backdrop, artworkBytes };
    })
  );

  return router;
}

/** Null when it is not known, which counts as the whole season. */
function listEpisodes({ episodes }: DownloadView): number[] | null {
  return episodes.length > 0 ? episodes.map((e) => e.number) : null;
}

function toRunning({ season, torrentHashes }: DownloadView) {
  return { seasons: season === null ? [] : [season], torrentHashes };
}
