import { Router } from 'express';
import type { Request, RequestHandler, Response } from 'express';
import { isMovieFormat } from '../services/arrRequest.js';
import type { DownloadRemover } from '../services/downloadRemover.js';
import type { SeasonEpisodes } from '../services/downloadRemoverHelpers.js';
import type { ArrTitles, DownloadTarget } from '../services/downloads/arrTitles.js';
import {
  AlreadyRunningError,
  DownloadNotFoundError,
  ReleaseNotFoundError,
  sharesEpisodes,
} from '../services/downloads/downloadManager.js';
import type { DownloadManager } from '../services/downloads/downloadManager.js';
import type { DownloadOverviewReader, DownloadView } from '../services/downloads/downloadOverview.js';
import type { SeasonChoice } from '../services/downloads/releaseReader.js';
import type { UpcomingDownloads } from '../services/downloads/upcomingDownloads.js';
import { keepTitle } from '../services/keptTitle.js';
import type { KeptTitle } from '../services/keptTitle.js';
import { readCatalogInput } from '../services/libraryItemMapper.js';
import type { SeerrClient } from '../services/seerrClient.js';
import type { AddedDateStore } from '../store/addedDateStore.js';
import type { ArtworkStore } from '../store/artworkStore.js';
import type { CatalogStore } from '../store/catalogStore.js';
import type { DownloadPick } from '../store/downloadStore.js';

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
  upcoming: Pick<UpcomingDownloads, 'list' | 'change'>;
  catalog: CatalogStore;
  artwork?: ArtworkStore;
  addedDates?: AddedDateStore;
  /** Drops what is saved about the subtitles of deleted videos. */
  forgetSubtitles?: (itemIds: string[]) => void;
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
  if (!VALID_FORMATS.has(format)) throw new BadRequestError('Invalid media format');
  const tmdbId = Number(values.tmdbId);
  return {
    tmdbId: Number.isInteger(tmdbId) && tmdbId > 0 ? tmdbId : 0,
    format,
    title: String(values.title || ''),
    poster: values.poster ? String(values.poster) : undefined,
    folder: values.folder ? String(values.folder) : undefined,
    entryId: Number.isInteger(values.entryId) ? Number(values.entryId) : undefined,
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

function requireTitleAndSeason(values: Record<string, unknown>) {
  const target = readTarget(values);
  const season = readSeason(target, values.season);
  if (target.tmdbId <= 0 || season === undefined) {
    throw new BadRequestError('Choose a title and a season');
  }
  return { target, season };
}

function readNumbers(values: unknown[]): number[] {
  const numbers = values.map(Number);
  if (numbers.length === 0 || !numbers.every((n) => Number.isInteger(n) && n > 0)) {
    throw new BadRequestError('Choose the episodes first');
  }
  return [...new Set(numbers)].sort((a, b) => a - b);
}

/** Specials are found by their own names, so the search has to know which ones. */
function readSpecials(season: SeasonChoice, value: unknown): number[] | undefined {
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
    if (!releaseId || typeof releaseId !== 'string') throw new BadRequestError('Pick a release first');
    const all = typeof season !== 'number' || (season > 0 && episodes == null);
    return { releaseId, episodes: all ? null : readNumbers(Array.isArray(episodes) ? episodes : []) };
  });
}

function readKept(value: unknown): KeptTitle | undefined {
  if (value == null) return undefined;
  const kept = readCatalogInput(value as Partial<KeptTitle>);
  if (!kept) throw new BadRequestError('Invalid catalog item');
  return kept;
}

function parseFreeSeason(target: DownloadTarget, raw: unknown): number | undefined {
  if (raw == null) return undefined;
  const parsed = raw === '' ? NaN : Number(raw);
  if (!Number.isInteger(parsed) || parsed < 0) throw new BadRequestError('Choose a valid season');
  if (isMovieFormat(target.format)) throw new BadRequestError('Movies do not have seasons');
  return parsed;
}

/** The episodes to delete, by season. Undefined for the whole title. */
function readChosenEpisodes(target: DownloadTarget, body: Record<string, unknown>): SeasonEpisodes[] | undefined {
  if (body.episodes === undefined) {
    if (target.entryId && !isMovieFormat(target.format)) {
      // The rest of the series is on other cards
      throw new BadRequestError('Choose the episodes first');
    }
    const season = parseFreeSeason(target, body.season);
    return season === undefined ? undefined : [{ season, numbers: null }];
  }
  if (!Array.isArray(body.episodes) || body.episodes.length === 0) {
    throw new BadRequestError('Choose the episodes first');
  }
  const bySeason = new Map<number, number[]>();
  for (const episode of body.episodes as unknown[]) {
    const { season, number } = (episode ?? {}) as Record<string, unknown>;
    const chosen = parseFreeSeason(target, season ?? '')!;
    bySeason.set(chosen, [...(bySeason.get(chosen) ?? []), ...readNumbers([number])]);
  }
  return [...bySeason].map(([season, numbers]) => ({ season, numbers: [...new Set(numbers)] }));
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

function answer(work: (req: Request) => Promise<unknown>): RequestHandler {
  return async (req, res) => {
    try {
      res.json((await work(req)) ?? { ok: true });
    } catch (err) {
      sendError(res, err);
    }
  };
}

/** Null when it is not known, which counts as the whole season. */
function listEpisodes({ episodes }: DownloadView): number[] | null {
  return episodes.length > 0 ? episodes.map((e) => e.number) : null;
}

function toRunning({ season, torrentHashes }: DownloadView) {
  return { seasons: season === null ? [] : [season], torrentHashes };
}

async function lookupRemovedItemIds(
  deps: Pick<DownloadsRoutesDeps, 'forgetSubtitles' | 'getMediaItemIds'>,
  target: DownloadTarget,
  chosen?: SeasonEpisodes[]
): Promise<string[]> {
  if (!deps.forgetSubtitles || !deps.getMediaItemIds) return [];
  try {
    const { getMediaItemIds } = deps;
    const mediaType = isMovieFormat(target.format) ? 'movie' : 'tv';
    if (!chosen) return await getMediaItemIds({ tmdbId: target.tmdbId, mediaType });
    const perSeason = await Promise.all(
      chosen.map(({ season, numbers }) =>
        getMediaItemIds({ tmdbId: target.tmdbId, mediaType, season, episodes: numbers ?? undefined })
      )
    );
    return perSeason.flat();
  } catch {
    return [];
  }
}

function registerQueryRoutes(router: Router, deps: DownloadsRoutesDeps): void {
  const { manager, overview, upcoming, requireAdmin, requireAdminOrMod } = deps;

  router.get('/', requireAdminOrMod, answer(() => overview.read()));
  router.get('/recent', requireAdminOrMod, answer(async () => ({ items: await overview.readRecent() })));

  /** What is downloaded by itself as soon as it is out. */
  router.get('/upcoming', requireAdmin, answer(async () => ({ ids: await upcoming.list() })));
  router.put('/upcoming', requireAdmin, answer(async ({ body }) => {
    const target = readTarget(body);
    if (target.tmdbId <= 0 || typeof body.isOn !== 'boolean') throw new BadRequestError('Choose a valid title');
    await upcoming.change(target, body.isOn);
  }));

  /** Sends the results so far, one line of JSON for each update. */
  router.get('/releases', requireAdmin, async (req, res) => {
    let parsed: { target: DownloadTarget; season: SeasonChoice; specials?: number[] };
    try {
      const { target, season } = requireTitleAndSeason(req.query);
      parsed = { target, season, specials: readSpecials(season, req.query.episodes) };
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
      send(
        await manager.searchReleases(parsed.target, parsed.season, {
          signal: controller.signal,
          fresh: req.query.fresh === '1',
          specials: parsed.specials,
          onUpdate: send,
        })
      );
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
      const { target, season } = requireTitleAndSeason(query);
      if (typeof season !== 'number') throw new BadRequestError('Choose a title and a season');
      return manager.readContents(target, season, String(query.releaseId ?? ''), controller.signal);
    })(req, res, () => undefined);
  });
}

function registerJobRoutes(router: Router, deps: DownloadsRoutesDeps): void {
  const { manager, overview, remover, titles, catalog, artwork, seerr, preserveMovieAddedAt, requireAdmin } = deps;

  router.post(
    '/',
    requireAdmin,
    answer(async ({ body }) => {
      const { target, season } = requireTitleAndSeason(body);
      const picks = readPicks(season, body.picks);
      const kept = readKept(body.keepInCatalog);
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
      if (others.length > 0 && !body.replace) throw new AlreadyRunningError('This is already downloading');
      if (isMovieFormat(target.format) && preserveMovieAddedAt) {
        await preserveMovieAddedAt(target.tmdbId).catch(() => {});
      }
      // What is there already only goes once the new release is checked
      await manager.start(target, season, picks, {
        replacing: Boolean(body.replacing),
        replace: Boolean(body.replace),
        endsOthers: others.map(toRunning),
        kept,
      });
    })
  );

  router.post('/:id/retry', requireAdmin, answer(({ params }) => manager.retry(String(params.id))));
  router.post('/:id/subtitles', requireAdmin, answer(async ({ params }) => manager.searchSubtitles(String(params.id))));
  router.delete('/:id', requireAdmin, answer(async ({ params }) => manager.dismiss(String(params.id))));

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
      /** Downloads that Sonarr or Radarr started are only known from their own list. */
      const { downloads } = await overview.read();
      const other = downloads.find((d) => d.id === id);
      if (!other) throw new NotFoundError('This download no longer exists');
      await remover.cancel(other, toRunning(other));
    })
  );
}

function registerFreeRoute(router: Router, deps: DownloadsRoutesDeps): void {
  const { manager, remover, catalog, artwork, addedDates, forgetSubtitles, seerr, requireAdmin } = deps;

  router.post(
    '/free',
    requireAdmin,
    answer(async ({ body }) => {
      const target = readTarget(body);
      if (target.tmdbId <= 0) throw new BadRequestError('Choose a valid title');
      const chosen = readChosenEpisodes(target, body);
      const kept = readKept(body.keepInCatalog);
      const mediaType = isMovieFormat(target.format) ? 'movie' : 'tv';
      const removedItemIds = await lookupRemovedItemIds(deps, target, chosen);
      if (!chosen) {
        await manager.forget(target);
        await remover.deleteTitle(target);
        if (isMovieFormat(target.format)) addedDates?.remove('movie', target.tmdbId);
        if (!kept) {
          artwork?.remove(mediaType, target.tmdbId);
          catalog.removeByTmdb(target.tmdbId, mediaType);
        }
      } else {
        for (const { season, numbers } of chosen) await manager.forget(target, season, numbers);
        await remover.deleteEpisodes(target, chosen);
      }
      if (removedItemIds.length > 0) forgetSubtitles?.(removedItemIds);
      if (!kept) return { ok: true };
      const { poster, backdrop, artworkBytes } = await keepTitle(catalog, seerr, kept, artwork);
      return { ok: true, poster, backdrop, artworkBytes };
    })
  );
}

export function createDownloadsRoutes(deps: DownloadsRoutesDeps): Router {
  const router = Router();
  registerQueryRoutes(router, deps);
  registerJobRoutes(router, deps);
  registerFreeRoute(router, deps);
  return router;
}
