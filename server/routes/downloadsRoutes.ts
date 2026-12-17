import { Request, RequestHandler, Response, Router } from 'express';
import { isMovieFormat } from '../services/arrRequest.js';
import { BazarrClient } from '../services/bazarrClient.js';
import { DownloadRemover } from '../services/downloadRemover.js';
import { ArrTitles, DownloadTarget } from '../services/downloads/arrTitles.js';
import {
  AlreadyRunningError,
  DownloadManager,
  sharesEpisodes,
} from '../services/downloads/downloadManager.js';
import { DownloadOverviewReader, DownloadView } from '../services/downloads/downloadOverview.js';
import { KeptTitle, keepTitle } from '../services/keptTitle.js';
import { SeerrClient } from '../services/seerrClient.js';
import { AddedDateStore } from '../store/addedDateStore.js';
import { ArtworkStore } from '../store/artworkStore.js';
import { CatalogStore } from '../store/catalogStore.js';

interface DownloadsRoutesDeps {
  manager: DownloadManager;
  overview: DownloadOverviewReader;
  remover: DownloadRemover;
  titles: ArrTitles;
  bazarr: BazarrClient;
  catalog: CatalogStore;
  artwork?: ArtworkStore;
  addedDates?: AddedDateStore;
  preserveMovieAddedAt?: (tmdbId: number) => Promise<void>;
  seerr: SeerrClient;
  requireAdmin: RequestHandler;
  requireAdminOrMod: RequestHandler;
}

function readTarget(values: Record<string, unknown>): DownloadTarget {
  return {
    tmdbId: Number(values.tmdbId || 0),
    format: String(values.format || 'movie'),
    title: String(values.title || ''),
    poster: values.poster ? String(values.poster) : undefined,
  };
}

/** Null for movies, undefined when a series comes without a valid season. */
function readSeason(target: DownloadTarget, value: unknown): number | null | undefined {
  if (isMovieFormat(target.format)) return null;
  const season = Number(value);
  return Number.isInteger(season) && season > 0 ? season : undefined;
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
  const status = err instanceof AlreadyRunningError ? 409 : 502;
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
  preserveMovieAddedAt,
  seerr,
  requireAdmin,
  requireAdminOrMod,
}: DownloadsRoutesDeps): Router {
  const router = Router();

  /** Downloads that Sonarr or Radarr started are only known from their own list. */
  const findOther = async (id: string): Promise<DownloadView> => {
    const { downloads } = await overview.read();
    const found = downloads.find((d) => d.id === id);
    if (!found) throw new Error('This download no longer exists');
    return found;
  };

  const isOwn = (id: string) => manager.list().some((r) => r.id === id);

  router.get('/', requireAdminOrMod, answer(() => overview.read()));

  router.get(
    '/recent',
    requireAdminOrMod,
    answer(async () => ({ items: await overview.readRecent() }))
  );

  /** Sends the results so far, one line of JSON for each update. */
  router.get('/releases', requireAdminOrMod, async (req, res) => {
    const target = readTarget(req.query);
    const season = readSeason(target, req.query.season);
    if (!target.tmdbId || season === undefined) {
      res.status(400).json({ error: 'Choose a title and a season' });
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
        onUpdate: send,
      });
      send(result);
    } catch (err) {
      send({ error: err instanceof Error ? err.message : 'The search failed' });
    }
    res.end();
  });

  router.post(
    '/',
    requireAdmin,
    answer(async ({ body }) => {
      const target = readTarget(body);
      const season = readSeason(target, body.season);
      if (!target.tmdbId || season === undefined) throw new Error('Choose a title and a season');
      if (!body.releaseId) throw new Error('Pick a release first');
      const releaseId = String(body.releaseId);
      const episodes = manager.episodesOf(releaseId, season);

      // Downloads of other episodes of the same season keep going
      const { downloads } = await overview.read();
      const others = downloads.filter(
        (d) =>
          d.startedBy !== 'app' &&
          d.tmdbId === target.tmdbId &&
          isMovieFormat(d.format) === isMovieFormat(target.format) &&
          d.season === season &&
          !['ready', 'failed'].includes(d.step) &&
          sharesEpisodes(listEpisodes(d), episodes)
      );
      const isOwnRunning = manager.isRunning(target, season, episodes);
      if (isOwnRunning || others.length > 0) {
        if (!body.replace) throw new AlreadyRunningError('This is already downloading');
        await manager.forget(target, season, episodes);
        for (const other of others) await remover.clear(target, toRunning(other));
      }
      if (isMovieFormat(target.format) && target.tmdbId > 0 && preserveMovieAddedAt) {
        await preserveMovieAddedAt(target.tmdbId).catch(() => {});
      }
      if (body.replacing) {
        await manager.start(target, season, releaseId, { replacing: true });
      } else {
        await manager.start(target, season, releaseId);
      }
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
      if (isOwn(id)) {
        await manager.cancel(id);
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
    answer(({ params }) => manager.dismiss(String(params.id)))
  );

  router.post(
    '/subtitles',
    requireAdmin,
    answer(async ({ body }) => {
      const target = readTarget(body);
      const source = isMovieFormat(target.format) ? 'radarr' : 'sonarr';
      const found = await titles.findExisting(source, target.tmdbId);
      if (!found) throw new Error('This title is not in the library');
      await bazarr.searchMissing(source, found.id);
    })
  );

  router.post(
    '/subtitles/replace',
    requireAdmin,
    answer(async ({ body }) => {
      const target = readTarget(body);
      const source = isMovieFormat(target.format) ? 'radarr' : 'sonarr';
      const found = await titles.findExisting(source, target.tmdbId);
      if (!found) throw new Error('This title is not in the library');
      const season = Number(body.season);
      const episode = Number(body.episode);
      const isEpisode = source === 'sonarr' && Number.isInteger(season) && Number.isInteger(episode);
      if (source === 'sonarr' && !isEpisode) throw new Error('Choose an episode first');
      const replaced = await bazarr.replaceEnglish(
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
      const season = body.season === undefined ? undefined : Number(body.season);
      const kept = body.keepInCatalog as KeptTitle | undefined;
      await manager.forget(target, season);
      if (season === undefined) {
        await remover.deleteTitle(target);
        if (isMovieFormat(target.format) && target.tmdbId > 0) {
          addedDates?.remove('movie', target.tmdbId);
        }
      } else {
        await remover.deleteSeason(target, season);
      }
      if (!kept?.id || !kept.title) return { ok: true };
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
