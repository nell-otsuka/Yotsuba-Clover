import { Router } from 'express';
import type { RequestHandler, Response } from 'express';
import type { AuthenticatedRequest } from '../middleware/auth.js';
import type { BazarrClient } from '../services/bazarrClient.js';
import type { ArrTitles } from '../services/downloads/arrTitles.js';
import type { JellyfinClient } from '../services/jellyfinClient.js';
import type { SubtitleGuard } from '../services/subtitles/subtitleGuard.js';
import {
  deleteExternalSubtitle,
  downloadManualSubtitle,
  loadSubtitleState,
  searchManualSubtitles,
  SubtitleOperationError,
} from '../services/subtitles/subtitlesOperations.js';
import type { SubtitlesOpsDeps } from '../services/subtitles/subtitlesOperations.js';
import {
  applySeriesVisibilityBatch,
  groupSeriesSubtitleTracks,
  loadSeriesSubtitleState,
  parseEpisode,
  parseEpisodeKeys,
  parseFormat,
  parseSeasonFilter,
} from '../services/subtitles/subtitleTracks.js';
import type {
  BatchVisibilityMatch,
  GroupedSeriesSubtitleTrack,
  MediaFormat,
} from '../services/subtitles/subtitleTracks.js';
import type { SubtitleFitStore } from '../store/subtitleFitStore.js';
import type { SubtitleVisibilityStore } from '../store/subtitleVisibilityStore.js';

export { groupSeriesSubtitleTracks };
export type { GroupedSeriesSubtitleTrack };

interface SubtitlesRoutesDeps {
  bazarr: BazarrClient;
  titles: ArrTitles;
  jellyfin: JellyfinClient;
  subtitleVisibility: SubtitleVisibilityStore;
  subtitleFits?: SubtitleFitStore;
  subtitleGuard?: SubtitleGuard;
  requireAdmin: RequestHandler;
  pollIntervalMs?: number;
  downloadWaitMs?: number;
  deleteWaitMs?: number;
}

const DEFAULT_POLL_INTERVAL_MS = 500;
const DEFAULT_DOWNLOAD_WAIT_MS = 12_000;
const DEFAULT_DELETE_WAIT_MS = 8_000;

function sendSubtitleError(res: Response, err: unknown, fallback: string): void {
  const status = err instanceof SubtitleOperationError ? err.status : 502;
  res.status(status).json({ error: err instanceof Error ? err.message : fallback });
}

function readTrimmed(raw: unknown): string {
  return typeof raw === 'string' ? raw.trim() : '';
}

function parseTargetBody(body: Record<string, unknown>) {
  const tmdbId = Number(body.tmdbId);
  const format = parseFormat(body.format);
  if (!Number.isFinite(tmdbId) || tmdbId <= 0 || !format) return null;
  return {
    tmdbId,
    format,
    jellyfinItemId: readTrimmed(body.jellyfinItemId),
    episode: parseEpisode(body.season, body.episode),
  };
}

function parseTargetWithPair(body: Record<string, unknown>, firstKey: string, secondKey: string) {
  const target = parseTargetBody(body);
  const first = readTrimmed(body[firstKey]);
  const second = readTrimmed(body[secondKey]);
  if (!target || !first || !second) return null;
  return {
    base: { ...target, hi: Boolean(body.hi), forced: Boolean(body.forced) },
    first,
    second,
  };
}

function parseDownloadBody(body: Record<string, unknown>) {
  const parsed = parseTargetWithPair(body, 'provider', 'subtitle');
  return parsed
    ? { ...parsed.base, provider: parsed.first, subtitle: parsed.second, releaseInfo: String(body.releaseInfo || '') }
    : null;
}

function parseDeleteBody(body: Record<string, unknown>) {
  const parsed = parseTargetWithPair(body, 'path', 'language');
  return parsed ? { ...parsed.base, path: parsed.first, language: parsed.second } : null;
}

function hasValidMatch(match: unknown): match is BatchVisibilityMatch {
  if (!match || typeof match !== 'object') return false;
  const candidate = match as Partial<BatchVisibilityMatch>;
  return (
    typeof candidate.label === 'string' &&
    typeof candidate.language === 'string' &&
    typeof candidate.codec === 'string' &&
    typeof candidate.isExternal === 'boolean'
  );
}

function createBodyAction<T>(
  parse: (body: Record<string, unknown>) => T | null,
  invalidMessage: string,
  run: (req: AuthenticatedRequest, input: T) => Promise<void>,
  fallback: string
): RequestHandler {
  return async (req: AuthenticatedRequest, res) => {
    const input = parse((req.body || {}) as Record<string, unknown>);
    if (!input) {
      res.status(400).json({ error: invalidMessage });
      return;
    }
    try {
      await run(req, input);
      res.json({ ok: true });
    } catch (err) {
      sendSubtitleError(res, err, fallback);
    }
  };
}

function registerTrackRoutes(router: Router, ops: SubtitlesOpsDeps, requireAdmin: RequestHandler): void {
  router.get('/state', requireAdmin, async (req: AuthenticatedRequest, res) => {
    const tmdbId = Number(req.query.tmdbId);
    const format = parseFormat(req.query.format);
    const jellyfinItemId = readTrimmed(req.query.jellyfinItemId);
    if (!Number.isFinite(tmdbId) || tmdbId <= 0 || !format || !jellyfinItemId) {
      res.status(400).json({ error: 'Valid tmdbId, format, and jellyfinItemId are required' });
      return;
    }
    try {
      const episode = parseEpisode(req.query.season, req.query.episode);
      res.json(await loadSubtitleState(ops, req.session!, { tmdbId, format, jellyfinItemId, episode }));
    } catch (err) {
      sendSubtitleError(res, err, 'Could not load the subtitles');
    }
  });

  router.get('/search', requireAdmin, async (req, res) => {
    const tmdbId = Number(req.query.tmdbId);
    const format = parseFormat(req.query.format);
    if (!Number.isFinite(tmdbId) || tmdbId <= 0 || !format) {
      res.status(400).json({ error: 'Valid tmdbId and format are required' });
      return;
    }
    try {
      const episode = parseEpisode(req.query.season, req.query.episode);
      const jellyfinItemId = String(req.query.jellyfinItemId || '');
      res.json(await searchManualSubtitles(ops, { tmdbId, format, episode, jellyfinItemId }));
    } catch (err) {
      sendSubtitleError(res, err, 'Subtitle search failed');
    }
  });

  router.post(
    '/download',
    requireAdmin,
    createBodyAction(
      parseDownloadBody,
      'Missing required subtitle download fields',
      (req, input) => downloadManualSubtitle(ops, req.session!, input),
      'Subtitle download failed'
    )
  );

  router.delete(
    '/',
    requireAdmin,
    createBodyAction(
      parseDeleteBody,
      'Missing required subtitle delete fields',
      (req, input) => deleteExternalSubtitle(ops, req.session!, input),
      'Could not delete subtitle'
    )
  );
}

function registerSeriesRoutes(router: Router, ops: SubtitlesOpsDeps, requireAdmin: RequestHandler): void {
  router.patch('/visibility', requireAdmin, (req, res) => {
    const body = (req.body || {}) as Record<string, unknown>;
    const jellyfinItemId = readTrimmed(body.jellyfinItemId);
    const trackKey = readTrimmed(body.trackKey);
    if (!jellyfinItemId || !trackKey || typeof body.hidden !== 'boolean') {
      res.status(400).json({ error: 'jellyfinItemId, trackKey, and hidden boolean are required' });
      return;
    }
    res.json({
      hiddenKeys: ops.subtitleVisibility.setHidden(jellyfinItemId, trackKey, body.hidden),
    });
  });

  router.get('/series-state', requireAdmin, async (req: AuthenticatedRequest, res) => {
    const seriesJellyfinId = readTrimmed(req.query.seriesJellyfinId);
    const parsedSeason = parseSeasonFilter(req.query.season);
    const episodes = parseEpisodeKeys(req.query.episodes);
    if (!seriesJellyfinId) {
      res.status(400).json({ error: 'seriesJellyfinId is required' });
      return;
    }
    if (!parsedSeason.valid || episodes === null) {
      res.status(400).json({ error: 'Choose the episodes first' });
      return;
    }
    try {
      const part = { season: parsedSeason.value, episodes };
      res.json(await loadSeriesSubtitleState(ops, req.session!, seriesJellyfinId, part));
    } catch (err) {
      sendSubtitleError(res, err, 'Could not load the subtitles');
    }
  });

  router.patch('/visibility/batch', requireAdmin, async (req: AuthenticatedRequest, res) => {
    const body = (req.body || {}) as {
      seriesJellyfinId?: string;
      season?: number;
      episodes?: string;
      signature?: string;
      match?: BatchVisibilityMatch;
      hidden?: boolean;
      format?: MediaFormat;
    };
    const seriesJellyfinId = readTrimmed(body.seriesJellyfinId);
    const signature = readTrimmed(body.signature);
    const match = hasValidMatch(body.match) ? body.match : undefined;
    const parsedSeason = parseSeasonFilter(body.season);
    const episodes = parseEpisodeKeys(body.episodes);
    if (!seriesJellyfinId || (!signature && !match) || typeof body.hidden !== 'boolean') {
      res.status(400).json({
        error: 'seriesJellyfinId, signature or match track details, and hidden boolean are required',
      });
      return;
    }
    if (!parsedSeason.valid || episodes === null) {
      res.status(400).json({ error: 'Choose the episodes first' });
      return;
    }
    try {
      res.json(
        await applySeriesVisibilityBatch(ops, req.session!, {
          seriesJellyfinId,
          season: parsedSeason.value,
          episodes,
          signature: signature || undefined,
          match,
          hidden: body.hidden,
        })
      );
    } catch (err) {
      sendSubtitleError(res, err, 'Could not change the subtitles');
    }
  });
}

export function createSubtitlesRoutes(deps: SubtitlesRoutesDeps): Router {
  const router = Router();
  const ops: SubtitlesOpsDeps = {
    bazarr: deps.bazarr,
    titles: deps.titles,
    jellyfin: deps.jellyfin,
    subtitleVisibility: deps.subtitleVisibility,
    subtitleFits: deps.subtitleFits,
    subtitleGuard: deps.subtitleGuard,
    pollIntervalMs: deps.pollIntervalMs ?? DEFAULT_POLL_INTERVAL_MS,
    downloadWaitMs: deps.downloadWaitMs ?? DEFAULT_DOWNLOAD_WAIT_MS,
    deleteWaitMs: deps.deleteWaitMs ?? DEFAULT_DELETE_WAIT_MS,
  };
  registerTrackRoutes(router, ops, deps.requireAdmin);
  registerSeriesRoutes(router, ops, deps.requireAdmin);
  return router;
}
