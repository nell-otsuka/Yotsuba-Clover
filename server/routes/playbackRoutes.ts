import crypto from 'node:crypto';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { Request, RequestHandler, Response, Router } from 'express';
import type { AuthenticatedRequest } from '../middleware/auth.js';
import { JellyfinMediaSegmentDto, pickSkipSegments } from '../services/chapterSegments.js';
import {
  JellyfinClient,
  JellyfinError,
  JellyfinItemDto,
  JellyfinMediaSourceDto,
  JellyfinMediaStreamDto,
  resolveWatchThresholds,
} from '../services/jellyfinClient.js';
import type { MissingEpisodes } from '../services/missingEpisodes.js';
import type { Rewatches } from '../services/rewatches.js';
import type { ServiceKeyLoader } from '../services/serviceKeyLoader.js';
import { StreamTicketStore } from '../services/streamTickets.js';
import { addForeignLines } from '../services/subtitles/cues.js';
import { formatLangName, formatSubtitleLabel } from '../services/subtitles/trackLabel.js';
import {
  applyVideoQuality,
  readSourceVideo,
  takeSourceVideo,
  videoQualities,
  writeSourceVideo,
} from '../services/videoQuality.js';
import { isInProgress, readSavedWatchState } from '../services/watchState.js';
import type { SessionStore } from '../store/sessionStore.js';
import type { SubtitleFitStore } from '../store/subtitleFitStore.js';
import {
  subtitleTrackKey,
  SubtitleVisibilityStore,
} from '../store/subtitleVisibilityStore.js';
import { DEFAULT_LANGUAGE, getLanguage, isLanguage } from '../utils/languages.js';

interface PlaybackRoutesDeps {
  jellyfin: JellyfinClient;
  sessions: SessionStore;
  subtitleVisibility?: SubtitleVisibilityStore;
  subtitleFits?: SubtitleFitStore;
  keyLoader?: ServiceKeyLoader;
  getSubtitleLanguage?: () => string;
  rewatches?: Rewatches;
  missing?: MissingEpisodes;
  requireAuth: RequestHandler;
}

const TICKS_PER_SEC = 10_000_000;
const MEDIA_SEGMENTS_TIMEOUT_MS = 5_000;
/** Jellyfin reads the whole file the first time, which takes minutes for a big one. */
const SUBTITLE_PROXY_TIMEOUT_MS = 5 * 60_000;
const PROGRESS_SAVE_TIMEOUT_MS = 10_000;
const STOP_TRANSCODE_TIMEOUT_MS = 5_000;

/** Separates the conversions of two devices without putting the session id in an address. */
function playSessionKey(sessionId: string): string {
  return crypto.createHash('sha256').update(sessionId).digest('hex').slice(0, 16);
}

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

/** Rejects raw URLs containing encoded or literal traversal or backslash sequences. */
export function hasUnsafeRawPath(rawUrl: string): boolean {
  const pathPart = rawUrl.split('?')[0] || '';
  return (
    pathPart.includes('..') ||
    pathPart.includes('\\') ||
    pathPart.includes('\0') ||
    /%2e/i.test(pathPart) ||
    /%5c/i.test(pathPart) ||
    /%00/.test(pathPart)
  );
}

/** Validates an HLS sub-path relative to /Videos/:itemId/. */
export function isSafeHlsSubPath(subPath: string): boolean {
  if (!subPath || subPath.length > 512) return false;
  if (subPath.startsWith('/') || subPath.includes('\\') || subPath.includes('\0')) return false;
  let decoded: string;
  try {
    decoded = decodeURIComponent(subPath);
  } catch {
    return false;
  }
  if (decoded.startsWith('/') || decoded.includes('\\') || decoded.includes('\0')) return false;
  const segments = decoded.split('/');
  return !segments.some((seg) => seg === '' || seg === '.' || seg === '..');
}

/**
 * Ranks subtitle tracks so the server returns the preferred order:
 * full dialogue in the chosen language > SDH > pictures > signs/songs > other languages,
 * with ASS/SSA preferred over SRT/VTT within each tier.
 */
export function subtitleTrackRank(t: {
  language: string;
  label: string;
  codec: string;
  isSignsOrForced?: boolean;
  isPicture?: boolean;
}, wanted: string): number {
  const isWanted =
    isLanguage(t.language, wanted) || t.label.toLowerCase().includes(getLanguage(wanted).name.toLowerCase());
  const isSigns = Boolean(t.isSignsOrForced) || /forced|signs|songs|lyrics/i.test(t.label);
  const isSdh = /\bsdh\b/i.test(t.label);
  const codec = t.codec.toLowerCase();
  const codecRank =
    codec === 'ass' || codec === 'ssa'
      ? 0
      : codec === 'subrip' || codec === 'srt' || codec === 'vtt'
        ? 1
        : 2;
  const langTier = isWanted ? 0 : 1;
  // Pictures make the server convert the video, so text comes first
  const kindTier = (!isSigns && !isSdh ? 0 : !isSigns ? 1 : 4) + (t.isPicture ? 2 : 0);
  return langTier * 100 + kindTier * 10 + codecRank;
}

async function stopJellyfinTranscode(
  jellyfin: JellyfinClient,
  token: string,
  deviceId: string,
  playSessionId: string
): Promise<void> {
  try {
    const url = `${jellyfin.getBaseUrl()}/Videos/ActiveEncodings?deviceId=${encodeURIComponent(deviceId)}&playSessionId=${encodeURIComponent(playSessionId)}`;
    await fetch(url, {
      method: 'DELETE',
      headers: { Authorization: jellyfin.authHeader(token) },
      signal: AbortSignal.timeout(STOP_TRANSCODE_TIMEOUT_MS),
    });
  } catch {
    // Cleanup is best-effort and must not block playback or stop responses
  }
}

// Jellyfin calls its token api_key or ApiKey depending on the version
const TOKEN_PARAM = /^api_?key$/i;
const TOKEN_IN_PLAYLIST = /(?<=\?)api_?key=[^&\s"]+&?|&api_?key=[^&\s"]+/gi;

/** Subtitles that are pictures, which only the server can put on the video. */
const PICTURE_SUB_CODECS = new Set([
  'pgssub',
  'hdmv_pgs_subtitle',
  'dvdsub',
  'dvd_subtitle',
  'vobsub',
  'dvbsub',
  'dvb_subtitle',
]);

/** What an audio track is when it is not the plain one. */
function audioKind(title = ''): string {
  if (/commentary/i.test(title)) return 'Commentary';
  if (/audio description|descriptive|described/i.test(title)) return 'Audio Description';
  return '';
}

/** Where a track stands in the file among its own kind, counted from 1 like players do. */
function trackInFile(streams: JellyfinMediaStreamDto[], stream: JellyfinMediaStreamDto) {
  if (stream.IsExternal) return undefined;
  return streams.filter(
    (s) => s.Type === stream.Type && !s.IsExternal && s.Index <= stream.Index
  ).length;
}

function formatAudioLabel(s: JellyfinMediaStreamDto): string {
  const lang = formatLangName(s.Language);
  const ch =
    s.Channels === 6
      ? '5.1'
      : s.Channels === 8
      ? '7.1'
      : s.Channels === 2
      ? '2.0'
      : s.Channels === 1
      ? 'Mono'
      : s.Channels
      ? `${s.Channels}ch`
      : '';
  return [lang, audioKind(s.Title), ch].filter(Boolean).join(' ');
}

/** The names of all audio tracks. The codec only helps to tell two of the same name apart. */
export function labelAudioTracks(streams: JellyfinMediaStreamDto[]): string[] {
  const labels = streams.map(formatAudioLabel);
  return labels.map((label, i) =>
    labels.indexOf(label) === labels.lastIndexOf(label)
      ? label
      : [label, streams[i].Codec?.toUpperCase()].filter(Boolean).join(' ')
  );
}

/** Picks the first playable episode for a Series ID, preferring Season > 0 over Season 0 specials. */
export function pickFirstPlayableEpisode(eps: JellyfinItemDto[]): JellyfinItemDto | undefined {
  return (
    eps.find((e) => (e.ParentIndexNumber ?? 1) > 0 && !e.UserData?.Played) ||
    eps.find((e) => (e.ParentIndexNumber ?? 1) > 0) ||
    eps.find((e) => !e.UserData?.Played) ||
    eps[0]
  );
}

export function createPlaybackRoutes({
  jellyfin,
  sessions,
  subtitleVisibility,
  subtitleFits,
  keyLoader,
  getSubtitleLanguage = () => DEFAULT_LANGUAGE,
  rewatches,
  missing,
  requireAuth,
}: PlaybackRoutesDeps): Router {
  const router = Router();
  const tickets = new StreamTicketStore();
  const activeTranscodes = new Map<
    string,
    { deviceId: string; playSessionId: string; itemId: string }
  >();

  // Fetch stream URLs, audio/subtitle tracks, duration, and intro markers for a Jellyfin item
  router.get('/:itemId/info', requireAuth, async (req: AuthenticatedRequest, res) => {
    const session = req.session!;
    const itemId = String(req.params.itemId);
    const baseUrl = jellyfin.getBaseUrl();

    try {
      const [found, thresholds] = await Promise.all([
        jellyfin.getItem(session.userId, session.jellyfinToken, itemId),
        resolveWatchThresholds(jellyfin, keyLoader, session.jellyfinToken),
      ]);
      let jfItem = found;
      // If called with a Series ID before episodes finished hydrating, resolve its first playable episode
      if (jfItem.Type === 'Series') {
        const eps = await jellyfin.getSeriesEpisodes(session.userId, session.jellyfinToken, itemId);
        const firstEp = pickFirstPlayableEpisode(
          rewatches?.view(session.userId, itemId, eps).items ?? eps
        );
        if (firstEp) {
          jfItem = await jellyfin.getItem(session.userId, session.jellyfinToken, firstEp.Id);
        }
      }
      const titleId = jfItem.SeriesId ?? jfItem.Id;
      jfItem = rewatches?.view(session.userId, titleId, [jfItem]).items[0] ?? jfItem;
      const resolvedId = jfItem.Id;
      const source: JellyfinMediaSourceDto | undefined = jfItem.MediaSources?.[0];
      const mediaSourceId = source?.Id || resolvedId;
      const streams = source?.MediaStreams || [];

      const videoStream = streams.find((s) => s.Type === 'Video');
      const videoCodec = (videoStream?.Codec || '').toLowerCase();
      const videoBitDepth = videoStream?.BitDepth || 8;
      const container = (source?.Container || '').toLowerCase();

      const audioStreams = streams.filter((s) => s.Type === 'Audio');
      const audioLabels = labelAudioTracks(audioStreams);
      const audioTracks = audioStreams.map((s, i) => ({
          index: s.Index,
          language: s.Language || 'und',
          codec: (s.Codec || '').toLowerCase(),
          label: audioLabels[i],
          isDefault: Boolean(s.IsDefault),
          isExtra: Boolean(audioKind(s.Title)),
          trackInFile: trackInFile(streams, s),
        }));

      const rawSubTracks = streams
        .filter((s) => s.Type === 'Subtitle')
        .filter((s) => subtitleFits?.get(resolvedId, subtitleTrackKey(s))?.status !== 'wrong')
        .filter((s) => !/commentary|trivia/i.test(`${s.Title || ''} ${s.DisplayTitle || ''}`))
        .map((s) => {
          const trackKey = subtitleTrackKey(s);
          const fit = subtitleFits?.get(resolvedId, trackKey);
          const { label, isSignsOrForced } = formatSubtitleLabel(s, fit);
          const language = s.Language || fit?.language || 'und';
          const isPicture = PICTURE_SUB_CODECS.has((s.Codec || '').toLowerCase());
          return {
            index: s.Index,
            trackKey,
            language,
            codec: (s.Codec || 'srt').toLowerCase(),
            label: isPicture ? `${label}, Fixed Look` : label,
            isDefault: Boolean(s.IsDefault),
            isExternal: Boolean(s.IsExternal),
            isPicture,
            foreignIndex: undefined as number | undefined,
            trackInFile: trackInFile(streams, s),
            hidden: subtitleVisibility ? subtitleVisibility.isHidden(resolvedId, trackKey) : false,
            isSignsOrForced,
            isSdh: Boolean(s.IsHearingImpaired) || /\bsdh\b/i.test(label),
            vttUrl: isPicture
              ? null
              : `/api/playback/proxy/sub/${encodeURIComponent(resolvedId)}/${encodeURIComponent(mediaSourceId)}/${s.Index}/Stream.vtt?k=${encodeURIComponent(trackKey)}`,
          };
        });

      // A full subtitle often leaves out what is said in a foreign or made-up language
      const foreignLines = rawSubTracks.find(
        (t) => !t.isPicture && subtitleFits?.get(resolvedId, t.trackKey)?.status === 'partial'
      );
      const fullTracks = rawSubTracks.filter(
        (t) =>
          foreignLines &&
          !t.isPicture &&
          !t.isSignsOrForced &&
          t.language.slice(0, 2) === foreignLines.language.slice(0, 2)
      );
      for (const t of fullTracks) {
        t.vttUrl += `&foreign=${foreignLines?.index}`;
        t.foreignIndex = foreignLines?.index;
      }

      const wanted = getSubtitleLanguage();
      const subtitleTracks = rawSubTracks
        // Already part of the full subtitle, so it is not offered a second time
        .filter((t) => t !== foreignLines || !fullTracks.some((full) => !full.hidden))
        .sort((a, b) => subtitleTrackRank(a, wanted) - subtitleTrackRank(b, wanted));

      const defaultAudioIdx =
        audioTracks.find((a) => a.isDefault)?.index ?? audioTracks[0]?.index;

      const durationSec = jfItem.RunTimeTicks
        ? Math.round(jfItem.RunTimeTicks / TICKS_PER_SEC)
        : 0;
      // Like in the library: what was seen, or barely started, begins at the beginning
      const resumeSec = isInProgress(jfItem, thresholds)
        ? Math.round(jfItem.UserData!.PlaybackPositionTicks! / TICKS_PER_SEC)
        : 0;

      // Recaps, openings and endings from the chapters and Jellyfin's segments (from its plugins, if any)
      let mediaSegments: JellyfinMediaSegmentDto[] | undefined;
      const segAbort = createRequestAbort(res, MEDIA_SEGMENTS_TIMEOUT_MS);
      try {
        const segRes = await fetch(
          `${baseUrl}/MediaSegments/${encodeURIComponent(resolvedId)}?includeSegmentTypes=Intro&includeSegmentTypes=Outro&includeSegmentTypes=Recap`,
          {
            headers: { Authorization: jellyfin.authHeader(session.jellyfinToken) },
            signal: segAbort.signal,
          }
        );
        if (segRes.ok) {
          mediaSegments = ((await segRes.json()) as { Items?: JellyfinMediaSegmentDto[] }).Items;
        }
      } catch {
        // Segments are optional; chapters still work without them
      } finally {
        segAbort.cleanup();
      }
      const { recap, intro, outro } = pickSkipSegments(jfItem.Chapters, mediaSegments, durationSec);

      // Extract Jellyfin Trickplay sprite metadata if available for seekbar hover previews
      let trickplay: {
        width: number;
        height: number;
        tileWidth: number;
        tileHeight: number;
        thumbnailCount: number;
        intervalMs: number;
        tileBaseUrl: string;
      } | null = null;
      const tpMap =
        jfItem.Trickplay?.[mediaSourceId] ||
        (jfItem.Trickplay ? Object.values(jfItem.Trickplay)[0] : undefined);
      if (tpMap) {
        const widths = Object.keys(tpMap)
          .map(Number)
          .filter((w) => Number.isFinite(w) && w > 0)
          .sort((a, b) => a - b);
        const chosenWidth = widths.find((w) => w >= 300) ?? widths[widths.length - 1];
        const tp = chosenWidth ? tpMap[String(chosenWidth)] : undefined;
        if (tp && tp.Width > 0 && tp.Height > 0 && tp.ThumbnailCount > 0 && tp.Interval > 0) {
          trickplay = {
            width: tp.Width,
            height: tp.Height,
            tileWidth: tp.TileWidth || 10,
            tileHeight: tp.TileHeight || 10,
            thumbnailCount: tp.ThumbnailCount,
            intervalMs: tp.Interval,
            tileBaseUrl: `/api/playback/proxy/trickplay/${encodeURIComponent(resolvedId)}/${tp.Width}`,
          };
        }
      }

      const sourceVideo = readSourceVideo(videoStream);
      const hlsParams = new URLSearchParams({ mediaSourceId });
      writeSourceVideo(hlsParams, sourceVideo);
      if (defaultAudioIdx !== undefined) {
        hlsParams.set('audioStreamIndex', String(defaultAudioIdx));
      }

      res.json({
        itemId: resolvedId,
        mediaSourceId,
        title: jfItem.Name,
        videoCodec,
        videoBitDepth,
        container,
        durationSec,
        resumeSec,
        directUrl: `/api/playback/proxy/stream/${encodeURIComponent(resolvedId)}?mediaSourceId=${encodeURIComponent(mediaSourceId)}`,
        hlsBaseUrl: `/api/playback/proxy/hls/${encodeURIComponent(resolvedId)}/master.m3u8?${hlsParams.toString()}`,
        qualities: videoQualities(sourceVideo),
        audioTracks,
        subtitleTracks,
        subtitlesInFile: streams.filter((s) => s.Type === 'Subtitle' && !s.IsExternal).length,
        recap,
        intro,
        outro,
        trickplay,
      });
    } catch (err) {
      if (!(err instanceof JellyfinError)) {
        res.status(503).json({ error: 'Jellyfin does not answer' });
        return;
      }
      res.status(err.status === 404 ? 404 : 502).json({ error: err.message });
    }
  });

  const pipeStream = async (
    req: Request,
    res: Response,
    source: { itemId: string; mediaSourceId: string; token: string }
  ) => {
    const upstreamUrl = `${jellyfin.getBaseUrl()}/Videos/${encodeURIComponent(source.itemId)}/stream?static=true&mediaSourceId=${encodeURIComponent(source.mediaSourceId)}&api_key=${encodeURIComponent(source.token)}`;
    // Players drop the connection on every seek, so stop reading from Jellyfin when they do
    const abort = new AbortController();
    res.on('close', () => abort.abort());

    try {
      const headers: Record<string, string> = {};
      if (req.headers.range) headers.Range = req.headers.range;
      const upstream = await fetch(upstreamUrl, {
        method: req.method,
        headers,
        signal: abort.signal,
      });
      res.status(upstream.status);
      for (const h of ['content-type', 'content-length', 'content-range', 'accept-ranges']) {
        const val = upstream.headers.get(h);
        if (val) res.setHeader(h, val);
      }
      if (upstream.body) {
        await pipeline(
          Readable.fromWeb(upstream.body as Parameters<typeof Readable.fromWeb>[0]),
          res
        );
      } else {
        res.end();
      }
    } catch {
      if (!res.headersSent) res.status(502).end();
      else res.destroy();
    }
  };

  // Direct stream proxy with HTTP Range support (for instant seeking & Direct Play)
  router.get('/proxy/stream/:itemId', requireAuth, async (req: AuthenticatedRequest, res) => {
    const itemId = String(req.params.itemId);
    await pipeStream(req, res, {
      itemId,
      mediaSourceId: String(req.query.mediaSourceId || itemId),
      token: req.session!.jellyfinToken,
    });
  });

  // HLS master/playlist/segment proxy (NVENC hardware transcoding / remuxing via Jellyfin)
  router.get(
    '/proxy/hls/:itemId/{*subPath}',
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const session = req.session!;
      const itemId = String(req.params.itemId);
      const rawSubPath = req.params.subPath;
      const subPath =
        rawSubPath === undefined
          ? 'master.m3u8'
          : Array.isArray(rawSubPath)
            ? rawSubPath.join('/')
            : String(rawSubPath);

      if (hasUnsafeRawPath(req.originalUrl) || !isSafeHlsSubPath(subPath)) {
        res.status(400).json({ error: 'Invalid HLS path' });
        return;
      }

      const params = new URLSearchParams();
      for (const [k, v] of Object.entries(req.query)) {
        if (typeof v === 'string' && !TOKEN_PARAM.test(k)) params.set(k, v);
      }

      const sessionKey = playSessionKey(session.sessionId);
      let startedPlaySessionId: string | null = null;
      if (subPath === 'master.m3u8') {
        const allowHevc = params.get('allowHevc') === '1';
        params.delete('allowHevc');
        const audioIdx = params.get('audioStreamIndex');
        const safeAudio = audioIdx ? audioIdx.replace(/[^a-zA-Z0-9_-]/g, '') || 'none' : 'none';
        const videoCodec = allowHevc ? 'hevc,h264' : 'h264';
        const audioCodec = 'aac,mp3';
        const codecKey = `${allowHevc ? 'hevc' : 'h264'}_aac`;
        const safeItemKey = itemId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 16) || 'item';
        const nonce = crypto.randomBytes(6).toString('hex');
        const deviceId = `yotsuba-clover-${sessionKey}`;
        const playSessionId = `yotsuba-${sessionKey}-${safeItemKey}-a${safeAudio}-${codecKey}-${nonce}`;

        const previous = activeTranscodes.get(sessionKey);
        activeTranscodes.set(sessionKey, { deviceId, playSessionId, itemId });
        startedPlaySessionId = playSessionId;
        if (previous && previous.playSessionId !== playSessionId) {
          void stopJellyfinTranscode(
            jellyfin,
            session.jellyfinToken,
            previous.deviceId,
            previous.playSessionId
          );
        }

        params.set('VideoCodec', videoCodec);
        params.set('AudioCodec', audioCodec);
        params.set('TranscodingMaxAudioChannels', '2');
        params.set('SegmentContainer', 'mp4');
        params.set('MinSegments', '1');
        applyVideoQuality(params, params.get('quality'), takeSourceVideo(params));
        params.delete('quality');
        if (params.has('subtitleStreamIndex')) params.set('SubtitleMethod', 'Encode');
        params.set('BreakOnNonKeyFrames', 'true');
        params.set('DeviceId', deviceId);
        params.set('PlaySessionId', playSessionId);
      }
      params.set('api_key', session.jellyfinToken);

      const safeUpstreamPath = subPath.split('/').map(encodeURIComponent).join('/');
      const upstreamUrl = `${jellyfin.getBaseUrl()}/Videos/${encodeURIComponent(itemId)}/${safeUpstreamPath}?${params.toString()}`;
      const abort = new AbortController();
      const onClose = () => abort.abort();
      res.on('close', onClose);
      try {
        const upstream = await fetch(upstreamUrl, {
          signal: abort.signal,
          headers: {
            Authorization: jellyfin.authHeader(session.jellyfinToken),
          },
        });
        if (
          startedPlaySessionId &&
          !upstream.ok &&
          activeTranscodes.get(sessionKey)?.playSessionId === startedPlaySessionId
        ) {
          activeTranscodes.delete(sessionKey);
        }
        res.status(upstream.status);
        const ct = upstream.headers.get('content-type');
        if (ct) res.setHeader('Content-Type', ct);

        if (subPath.endsWith('.m3u8')) {
          const text = await upstream.text();
          // The proxy adds the token on the server, so the browser never needs it
          const cleaned = text.replace(TOKEN_IN_PLAYLIST, '');
          res.send(cleaned);
        } else if (upstream.body) {
          await pipeline(
            Readable.fromWeb(upstream.body as Parameters<typeof Readable.fromWeb>[0]),
            res
          );
        } else {
          res.end();
        }
      } catch {
        if (!res.headersSent) res.status(502).end();
        else res.destroy();
      } finally {
        res.off('close', onClose);
      }
    }
  );

  /** A text subtitle as .vtt or .ass, converted cleanly by Jellyfin. */
  const sendSubtitle = async (
    req: Request,
    res: Response,
    source: { itemId: string; mediaSourceId: string; token: string }
  ) => {
    const { itemId, mediaSourceId, token } = source;
    const ext = req.params.ext === 'ass' ? 'ass' : 'vtt';
    const upstreamUrl = `${jellyfin.getBaseUrl()}/Videos/${encodeURIComponent(itemId)}/${encodeURIComponent(mediaSourceId)}/Subtitles/${encodeURIComponent(String(req.params.index))}/0/Stream.${ext}?api_key=${encodeURIComponent(token)}`;

    const subAbort = createRequestAbort(res, SUBTITLE_PROXY_TIMEOUT_MS);
    try {
      const upstream = await fetch(upstreamUrl, { signal: subAbort.signal });
      if (!upstream.ok) {
        res.status(upstream.status).end();
        return;
      }
      res.setHeader(
        'Content-Type',
        ext === 'vtt' ? 'text/vtt; charset=utf-8' : 'text/plain; charset=utf-8'
      );
      res.setHeader('Cache-Control', 'no-store');
      let text = await upstream.text();
      const foreign = Number(req.query.foreign);
      if (ext === 'vtt' && req.query.foreign && Number.isInteger(foreign) && foreign >= 0) {
        text = await jellyfin
          .getSubtitleText(token, itemId, mediaSourceId, foreign, 'vtt')
          .then((lines) => addForeignLines(text, lines))
          .catch(() => text);
      }
      res.send(text);
    } catch {
      if (!res.headersSent) res.status(502).end();
    } finally {
      subAbort.cleanup();
    }
  };

  router.get(
    '/proxy/sub/:itemId/:mediaSourceId/:index/Stream.:ext',
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      await sendSubtitle(req, res, {
        itemId: String(req.params.itemId),
        mediaSourceId: String(req.params.mediaSourceId),
        token: req.session!.jellyfinToken,
      });
    }
  );

  // Proxy Jellyfin Trickplay sprite sheet JPEGs for seekbar hover previews
  router.get('/proxy/trickplay/:itemId/:width/:tileIndex.jpg', requireAuth, async (req: AuthenticatedRequest, res) => {
    const session = req.session!;
    const itemId = String(req.params.itemId);
    const width = Number(req.params.width);
    const tileIndex = Number(req.params.tileIndex);
    if (!Number.isFinite(width) || !Number.isFinite(tileIndex) || tileIndex < 0) {
      res.status(400).end();
      return;
    }
    const upstreamUrl = `${jellyfin.getBaseUrl()}/Videos/${encodeURIComponent(itemId)}/Trickplay/${width}/${tileIndex}.jpg`;
    try {
      const upstream = await fetch(upstreamUrl, {
        headers: {
          Authorization: jellyfin.authHeader(session.jellyfinToken),
        },
        signal: AbortSignal.timeout(8000),
      });
      if (!upstream.ok) {
        res.status(upstream.status).end();
        return;
      }
      res.setHeader('Content-Type', upstream.headers.get('content-type') || 'image/jpeg');
      res.setHeader('Cache-Control', 'public, max-age=86400');
      const buf = Buffer.from(await upstream.arrayBuffer());
      res.send(buf);
    } catch {
      res.status(502).end();
    }
  });

  // Saves the playback position in Jellyfin. A stop also answers with what Jellyfin saved for the
  // movie or series, so the app shows the confirmed resume point instead of guessing.
  router.post('/progress', requireAuth, async (req: AuthenticatedRequest, res) => {
    const session = req.session!;
    const { itemId, mediaSourceId, positionSec, isPaused, stopped } = req.body as {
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
    const endpoint = stopped ? '/Sessions/Playing/Stopped' : '/Sessions/Playing/Progress';
    const progressAbort = createRequestAbort(res, PROGRESS_SAVE_TIMEOUT_MS);

    try {
      const upstream = await fetch(`${jellyfin.getBaseUrl()}${endpoint}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: jellyfin.authHeader(session.jellyfinToken),
        },
        body: JSON.stringify({
          ItemId: itemId,
          MediaSourceId: mediaSourceId || itemId,
          PositionTicks: positionTicks,
          IsPaused: Boolean(isPaused),
          PlayMethod: 'Transcode',
        }),
        signal: progressAbort.signal,
      });
      if (stopped) {
        const sessionKey = playSessionKey(session.sessionId);
        const active = activeTranscodes.get(sessionKey);
        if (active && active.itemId === itemId) {
          activeTranscodes.delete(sessionKey);
          await stopJellyfinTranscode(
            jellyfin,
            session.jellyfinToken,
            active.deviceId,
            active.playSessionId
          );
        }
      }
      if (!upstream.ok) {
        res.status(502).json({ error: `Jellyfin did not save the position (${upstream.status})` });
        return;
      }
      const thresholds = await resolveWatchThresholds(jellyfin, keyLoader, session.jellyfinToken);
      await rewatches
        ?.recordPlay(session, itemId, positionTicks, thresholds)
        .catch((err) => console.warn('[rewatch] could not save the progress:', err));
      if (!stopped) {
        res.json({ ok: true });
        return;
      }
      // Jellyfin has stored a stop by the time it answers, so this reads the saved state
      const saved = await readSavedWatchState(
        jellyfin,
        session.userId,
        session.jellyfinToken,
        itemId,
        thresholds,
        rewatches,
        missing
      ).catch(() => undefined);
      res.json({ ok: true, saved });
    } catch {
      if (!res.headersSent) {
        res.status(502).json({ error: 'Jellyfin does not answer' });
      }
    } finally {
      progressAbort.cleanup();
    }
  });

  // Private link that lets MPV or Syncplay on the viewer's computer open one video
  router.get('/:itemId/native-source', requireAuth, (req: AuthenticatedRequest, res) => {
    const itemId = String(req.params.itemId);
    const ticket = tickets.create({
      sessionId: req.session!.sessionId,
      itemId,
      mediaSourceId: String(req.query.mediaSourceId || itemId),
    });
    res.json({ streamPath: `/api/playback/native-stream/${ticket}` });
  });

  /** What a private link opens, or null when it does not work anymore. */
  const openTicket = (req: Request) => {
    const ticket = tickets.get(String(req.params.ticket));
    const session = ticket && sessions.get(ticket.sessionId);
    return ticket && session ? { ...ticket, token: session.jellyfinToken } : null;
  };

  router.get('/native-stream/:ticket', async (req, res) => {
    const source = openTicket(req);
    if (source) await pipeStream(req, res, source);
    else res.status(404).end();
  });

  // A player shows the last part of the address as the name of the subtitle
  router.get('/native-stream/:ticket/sub/:index/:name.:ext', async (req, res) => {
    const source = openTicket(req);
    if (source) await sendSubtitle(req, res, source);
    else res.status(404).end();
  });

  return router;
}
