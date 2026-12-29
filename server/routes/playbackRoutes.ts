import { type Request, type RequestHandler, type Response, Router } from 'express';
import type { AuthenticatedRequest } from '../middleware/auth.js';
import {
  type JellyfinClient,
  JellyfinError,
  resolveWatchThresholds,
} from '../services/jellyfinClient.js';
import type { MissingEpisodes } from '../services/missingEpisodes.js';
import {
  buildPlaybackInfo,
  labelAudioTracks,
  pickFirstPlayableEpisode,
  subtitleTrackRank,
} from '../services/playbackInfo.js';
import {
  type ActiveTranscodeTracker,
  buildHlsParams,
  createActiveTranscodeTracker,
  fetchSubtitleStream,
  fetchTrickplayTile,
  hasUnsafeRawPath,
  isPlaylist,
  isSafeHlsSubPath,
  openDirectStream,
  openHlsUpstream,
  pipeWebBody,
  playSessionKey,
  postPlaybackProgress,
  type StreamSource,
  stripPlaylistToken,
} from '../services/playbackProxy.js';
import type { Rewatches } from '../services/rewatches.js';
import type { ServiceKeyLoader } from '../services/serviceKeyLoader.js';
import { StreamTicketStore } from '../services/streamTickets.js';
import { type ReadWatchStateOptions, readSavedWatchState } from '../services/watchState.js';
import type { SessionStore } from '../store/sessionStore.js';
import type { SubtitleFitStore } from '../store/subtitleFitStore.js';
import type { SubtitleVisibilityStore } from '../store/subtitleVisibilityStore.js';
import { DEFAULT_LANGUAGE } from '../utils/languages.js';
import { TICKS_PER_SEC } from '../utils/ticks.js';

export {
  hasUnsafeRawPath,
  isSafeHlsSubPath,
  labelAudioTracks,
  pickFirstPlayableEpisode,
  subtitleTrackRank,
};

interface PlaybackRoutesDeps {
  jellyfin: JellyfinClient;
  sessions: SessionStore;
  subtitleVisibility?: SubtitleVisibilityStore;
  subtitleFits?: SubtitleFitStore;
  keyLoader?: ServiceKeyLoader;
  getSubtitleLanguage?: () => string;
  rewatches?: Rewatches;
  missing?: MissingEpisodes;
  readCards?: (userId: string) => ReadWatchStateOptions['readCards'];
  requireAuth: RequestHandler;
}

const MEDIA_SEGMENTS_TIMEOUT_MS = 5_000;
/** Jellyfin reads the whole file the first time, which takes minutes for a big one. */
const SUBTITLE_PROXY_TIMEOUT_MS = 5 * 60_000;
const PROGRESS_SAVE_TIMEOUT_MS = 10_000;

function createRequestAbort(
  res: Response,
  timeoutMs: number
): { signal: AbortSignal; cleanup: () => void } {
  const controller = new AbortController();
  const onClose = () => controller.abort();
  res.on('close', onClose);
  return {
    signal: AbortSignal.any([controller.signal, AbortSignal.timeout(timeoutMs)]),
    cleanup: () => res.off('close', onClose),
  };
}

function normalizeHlsSubPath(rawSubPath: unknown): string {
  if (rawSubPath === undefined) return 'master.m3u8';
  return Array.isArray(rawSubPath) ? rawSubPath.join('/') : String(rawSubPath);
}

function createStreamHandlers(jellyfin: JellyfinClient) {
  const pipeStream = async (req: Request, res: Response, source: StreamSource) => {
    // Players drop the connection on every seek, so stop reading from Jellyfin when they do
    const abort = new AbortController();
    res.on('close', () => abort.abort());
    try {
      const upstream = await openDirectStream(jellyfin, source, {
        method: req.method,
        rangeHeader: req.headers.range,
        signal: abort.signal,
      });
      res.status(upstream.status);
      for (const h of ['content-type', 'content-length', 'content-range', 'accept-ranges']) {
        const val = upstream.headers.get(h);
        if (val) res.setHeader(h, val);
      }
      if (upstream.body) await pipeWebBody(upstream.body, res);
      else res.end();
    } catch {
      if (!res.headersSent) res.status(502).end();
      else res.destroy();
    }
  };

  /** A text subtitle as .vtt or .ass, converted cleanly by Jellyfin. */
  const sendSubtitle = async (req: Request, res: Response, source: StreamSource) => {
    const ext = req.params.ext === 'ass' ? 'ass' : 'vtt';
    const subAbort = createRequestAbort(res, SUBTITLE_PROXY_TIMEOUT_MS);
    try {
      const result = await fetchSubtitleStream(jellyfin, source, {
        index: String(req.params.index),
        ext,
        foreignQuery: req.query.foreign,
        signal: subAbort.signal,
      });
      if (!result.ok) {
        res.status(result.status).end();
        return;
      }
      res.setHeader(
        'Content-Type',
        ext === 'vtt' ? 'text/vtt; charset=utf-8' : 'text/plain; charset=utf-8'
      );
      res.setHeader('Cache-Control', 'no-store');
      res.send(result.text);
    } catch {
      if (!res.headersSent) res.status(502).end();
    } finally {
      subAbort.cleanup();
    }
  };

  return { pipeStream, sendSubtitle };
}

function registerPlaybackInfoRoute(router: Router, deps: PlaybackRoutesDeps): void {
  const getSubtitleLanguage = deps.getSubtitleLanguage ?? (() => DEFAULT_LANGUAGE);

  // Fetch stream URLs, audio/subtitle tracks, duration, and intro markers for a Jellyfin item
  router.get('/:itemId/info', deps.requireAuth, async (req: AuthenticatedRequest, res) => {
    const segAbort = createRequestAbort(res, MEDIA_SEGMENTS_TIMEOUT_MS);
    try {
      res.json(
        await buildPlaybackInfo(
          { ...deps, getSubtitleLanguage },
          req.session!,
          String(req.params.itemId),
          segAbort.signal
        )
      );
    } catch (err) {
      if (!(err instanceof JellyfinError)) {
        res.status(503).json({ error: 'Jellyfin does not answer' });
        return;
      }
      res.status(err.status === 404 ? 404 : 502).json({ error: err.message });
    } finally {
      segAbort.cleanup();
    }
  });
}

function registerPlaybackProgressRoute(
  router: Router,
  deps: PlaybackRoutesDeps,
  tracker: ActiveTranscodeTracker
): void {
  // Saves the playback position in Jellyfin. A stop also answers with what Jellyfin saved for the
  // movie or series, so the app shows the confirmed resume point instead of guessing.
  router.post('/progress', deps.requireAuth, async (req: AuthenticatedRequest, res) => {
    const session = req.session!;
    const { itemId, mediaSourceId, positionSec, isPaused, stopped } = (req.body || {}) as {
      itemId?: string;
      mediaSourceId?: string;
      positionSec?: number;
      isPaused?: boolean;
      stopped?: boolean;
    };
    if (!itemId || typeof itemId !== 'string') {
      res.status(400).json({ error: 'itemId required' });
      return;
    }

    const positionTicks = Math.max(0, Math.floor((Number(positionSec) || 0) * TICKS_PER_SEC));
    const stopConversion = stopped
      ? tracker.prepareStop(playSessionKey(session.sessionId), session.jellyfinToken, itemId)
      : undefined;
    // Leaving the page is what sends a stop, so nobody waits for its answer and it still counts
    const progressAbort = stopped
      ? { signal: AbortSignal.timeout(PROGRESS_SAVE_TIMEOUT_MS), cleanup: () => undefined }
      : createRequestAbort(res, PROGRESS_SAVE_TIMEOUT_MS);
    try {
      const upstream = await postPlaybackProgress(
        deps.jellyfin,
        session.jellyfinToken,
        { itemId, mediaSourceId, positionTicks, isPaused: Boolean(isPaused), stopped: Boolean(stopped) },
        progressAbort.signal
      ).finally(() => stopConversion?.());
      if (!upstream.ok) {
        res.status(502).json({ error: `Jellyfin did not save the position (${upstream.status})` });
        return;
      }
      const thresholds = await resolveWatchThresholds(deps.jellyfin, deps.keyLoader, session.jellyfinToken);
      await deps.rewatches
        ?.recordPlay(session, itemId, positionTicks, thresholds)
        .catch((err) => console.warn('[rewatch] could not save the progress:', err));
      if (!stopped) {
        res.json({ ok: true });
        return;
      }
      // Jellyfin has stored a stop by the time it answers, so this reads the saved state
      const saved = await readSavedWatchState(deps.jellyfin, session.userId, session.jellyfinToken, itemId, {
        thresholds,
        rewatches: deps.rewatches,
        missing: deps.missing,
        readCards: deps.readCards?.(session.userId),
      }).catch(() => undefined);
      res.json({ ok: true, saved });
    } catch {
      if (!res.headersSent) res.status(502).json({ error: 'Jellyfin does not answer' });
    } finally {
      progressAbort.cleanup();
    }
  });
}

function registerHlsProxyRoute(
  router: Router,
  deps: PlaybackRoutesDeps,
  tracker: ActiveTranscodeTracker
): void {
  // HLS master/playlist/segment proxy (NVENC hardware transcoding / remuxing via Jellyfin)
  router.get('/proxy/hls/:itemId/{*subPath}', deps.requireAuth, async (req: AuthenticatedRequest, res) => {
    const session = req.session!;
    const itemId = String(req.params.itemId);
    const subPath = normalizeHlsSubPath(req.params.subPath);
    if (hasUnsafeRawPath(req.originalUrl) || !isSafeHlsSubPath(subPath)) {
      res.status(400).json({ error: 'Invalid HLS path' });
      return;
    }

    const sessionKey = playSessionKey(session.sessionId);
    const { params, startedPlaySessionId } = buildHlsParams(
      req.query,
      { itemId, subPath, sessionKey, token: session.jellyfinToken },
      tracker
    );
    const abort = new AbortController();
    const onClose = () => abort.abort();
    res.on('close', onClose);
    try {
      const upstream = await openHlsUpstream(
        deps.jellyfin,
        { itemId, subPath, params, token: session.jellyfinToken },
        abort.signal
      );
      if (startedPlaySessionId && !upstream.ok) tracker.clearIfMatches(sessionKey, startedPlaySessionId);
      res.status(upstream.status);
      const ct = upstream.headers.get('content-type');
      if (ct) res.setHeader('Content-Type', ct);
      if (isPlaylist(subPath, ct)) res.send(stripPlaylistToken(await upstream.text()));
      else if (upstream.body) await pipeWebBody(upstream.body, res);
      else res.end();
    } catch {
      if (startedPlaySessionId) tracker.clearIfMatches(sessionKey, startedPlaySessionId);
      if (!res.headersSent) res.status(502).end();
      else res.destroy();
    } finally {
      res.off('close', onClose);
    }
  });
}

function registerMediaProxyRoutes(
  router: Router,
  deps: PlaybackRoutesDeps,
  handlers: ReturnType<typeof createStreamHandlers>
): void {
  // Direct stream proxy with HTTP Range support (for instant seeking & Direct Play)
  router.get('/proxy/stream/:itemId', deps.requireAuth, async (req: AuthenticatedRequest, res) => {
    const itemId = String(req.params.itemId);
    await handlers.pipeStream(req, res, {
      itemId,
      mediaSourceId: String(req.query.mediaSourceId || itemId),
      token: req.session!.jellyfinToken,
    });
  });

  router.get('/proxy/sub/:itemId/:mediaSourceId/:index/Stream.:ext', deps.requireAuth, async (req: AuthenticatedRequest, res) => {
    await handlers.sendSubtitle(req, res, {
      itemId: String(req.params.itemId),
      mediaSourceId: String(req.params.mediaSourceId),
      token: req.session!.jellyfinToken,
    });
  });

  // Proxy Jellyfin Trickplay sprite sheet JPEGs for seekbar hover previews
  router.get('/proxy/trickplay/:itemId/:width/:tileIndex.jpg', deps.requireAuth, async (req: AuthenticatedRequest, res) => {
    const width = Number(req.params.width);
    const tileIndex = Number(req.params.tileIndex);
    if (!Number.isFinite(width) || !Number.isFinite(tileIndex) || tileIndex < 0) {
      res.status(400).end();
      return;
    }
    try {
      const result = await fetchTrickplayTile(
        deps.jellyfin,
        req.session!.jellyfinToken,
        String(req.params.itemId),
        width,
        tileIndex
      );
      if (!result.ok) {
        res.status(result.status).end();
        return;
      }
      res.setHeader('Content-Type', result.contentType);
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.send(result.buffer);
    } catch {
      res.status(502).end();
    }
  });
}

function registerNativeStreamRoutes(
  router: Router,
  deps: PlaybackRoutesDeps,
  handlers: ReturnType<typeof createStreamHandlers>
): void {
  const tickets = new StreamTicketStore();

  // Private link that lets MPV or Syncplay on the viewer's computer open one video
  router.get('/:itemId/native-source', deps.requireAuth, (req: AuthenticatedRequest, res) => {
    const itemId = String(req.params.itemId);
    const ticket = tickets.create({
      sessionId: req.session!.sessionId,
      itemId,
      mediaSourceId: String(req.query.mediaSourceId || itemId),
    });
    res.json({ streamPath: `/api/playback/native-stream/${ticket}` });
  });

  /** What a private link opens, or null when it does not work anymore. */
  const openTicket = (req: Request): StreamSource | null => {
    const ticket = tickets.get(String(req.params.ticket));
    const session = ticket && deps.sessions.get(ticket.sessionId);
    return ticket && session ? { ...ticket, token: session.jellyfinToken } : null;
  };

  router.get('/native-stream/:ticket', async (req, res) => {
    const source = openTicket(req);
    if (source) await handlers.pipeStream(req, res, source);
    else res.status(404).end();
  });

  // A player shows the last part of the address as the name of the subtitle
  router.get('/native-stream/:ticket/sub/:index/:name.:ext', async (req, res) => {
    const source = openTicket(req);
    if (source) await handlers.sendSubtitle(req, res, source);
    else res.status(404).end();
  });
}

export function createPlaybackRoutes(deps: PlaybackRoutesDeps): Router {
  const router = Router();
  const tracker = createActiveTranscodeTracker(deps.jellyfin);
  const handlers = createStreamHandlers(deps.jellyfin);

  registerPlaybackInfoRoute(router, deps);
  registerPlaybackProgressRoute(router, deps, tracker);
  registerMediaProxyRoutes(router, deps, handlers);
  registerHlsProxyRoute(router, deps, tracker);
  registerNativeStreamRoutes(router, deps, handlers);

  return router;
}
