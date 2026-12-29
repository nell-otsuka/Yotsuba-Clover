import crypto from 'node:crypto';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { JellyfinMediaSegmentDto } from './chapterSegments.js';
import type { JellyfinClient } from './jellyfinClient.js';
import { addForeignLines } from './subtitles/cues.js';
import { applyVideoQuality, takeSourceVideo } from './videoQuality.js';

const STOP_TRANSCODE_TIMEOUT_MS = 5_000;
const TRICKPLAY_TIMEOUT_MS = 8_000;
// Jellyfin calls its token api_key or ApiKey depending on the version
const TOKEN_PARAM = /^(?:api_?key|x-emby-token)$/i;
const TOKEN_IN_PLAYLIST =
  /(?<=\?)(?:api_?key|x-emby-token)=[^&\s"]*&?|&(?:api_?key|x-emby-token)=[^&\s"]*/gi;
const MASTER_PLAYLIST = /^master\.m3u8$/i;
/** Everything Jellyfin sends for a conversion. The rest of its video paths are not for players. */
const HLS_FILE = /\.(?:m3u8|ts|m4s|mp4|m4a|aac|mp3|vtt)$/i;

export interface StreamSource {
  itemId: string;
  mediaSourceId: string;
  token: string;
}

export interface ProgressPayload {
  itemId: string;
  mediaSourceId?: string;
  positionTicks: number;
  isPaused: boolean;
}

/** Separates the conversions of two devices without putting the session id in an address. */
export function playSessionKey(sessionId: string): string {
  return crypto.createHash('sha256').update(sessionId).digest('hex').slice(0, 16);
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
  if (!HLS_FILE.test(subPath) || !HLS_FILE.test(decoded)) return false;
  const segments = decoded.split('/');
  return !segments.some((seg) => seg === '' || seg === '.' || seg === '..');
}

/** Whether an answer is a playlist, which can hold the token of the viewer. */
export function isPlaylist(subPath: string, contentType: string | null): boolean {
  return /\.m3u8$/i.test(subPath) || /mpegurl/i.test(contentType ?? '');
}

/** Strips Jellyfin token query params from proxied HLS playlists. */
export function stripPlaylistToken(text: string): string {
  return text.replace(TOKEN_IN_PLAYLIST, '');
}

/** Pipes a Web ReadableStream body to a Node writable stream. */
export async function pipeWebBody(
  body: ReadableStream<Uint8Array>,
  destination: NodeJS.WritableStream
): Promise<void> {
  await pipeline(Readable.fromWeb(body as Parameters<typeof Readable.fromWeb>[0]), destination);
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

/** Tracks active Jellyfin HLS transcodes per session so previous sessions stop cleanly. */
export function createActiveTranscodeTracker(jellyfin: JellyfinClient) {
  const activeTranscodes = new Map<
    string,
    { deviceId: string; playSessionId: string; itemId: string }
  >();

  return {
    startSession(
      sessionKey: string,
      token: string,
      entry: { deviceId: string; playSessionId: string; itemId: string }
    ): void {
      const previous = activeTranscodes.get(sessionKey);
      activeTranscodes.set(sessionKey, entry);
      if (previous && previous.playSessionId !== entry.playSessionId) {
        void stopJellyfinTranscode(jellyfin, token, previous.deviceId, previous.playSessionId);
      }
    },
    clearIfMatches(sessionKey: string, playSessionId: string): void {
      if (activeTranscodes.get(sessionKey)?.playSessionId === playSessionId) {
        activeTranscodes.delete(sessionKey);
      }
    },
    /** Ends what plays right now once it is called, and not what was started since. */
    prepareStop(sessionKey: string, token: string, itemId: string): () => Promise<void> {
      const active = activeTranscodes.get(sessionKey);
      return async () => {
        if (active?.itemId !== itemId) return;
        if (activeTranscodes.get(sessionKey)?.playSessionId !== active.playSessionId) return;
        activeTranscodes.delete(sessionKey);
        await stopJellyfinTranscode(jellyfin, token, active.deviceId, active.playSessionId);
      };
    },
  };
}

export type ActiveTranscodeTracker = ReturnType<typeof createActiveTranscodeTracker>;

/** Fetches optional Jellyfin media segments (Intro, Outro, Recap) for skip markers. */
export async function fetchMediaSegments(
  jellyfin: JellyfinClient,
  token: string,
  itemId: string,
  signal: AbortSignal
): Promise<JellyfinMediaSegmentDto[] | undefined> {
  try {
    const url = `${jellyfin.getBaseUrl()}/MediaSegments/${encodeURIComponent(itemId)}?includeSegmentTypes=Intro&includeSegmentTypes=Outro&includeSegmentTypes=Recap`;
    const segRes = await fetch(url, {
      headers: { Authorization: jellyfin.authHeader(token) },
      signal,
    });
    if (!segRes.ok) return undefined;
    return ((await segRes.json()) as { Items?: JellyfinMediaSegmentDto[] }).Items;
  } catch {
    return undefined;
  }
}

/** Opens the direct Jellyfin video stream upstream with optional HTTP Range support. */
export async function openDirectStream(
  jellyfin: JellyfinClient,
  source: StreamSource,
  opts: { method: string; rangeHeader?: string; signal: AbortSignal }
): Promise<globalThis.Response> {
  const upstreamUrl = `${jellyfin.getBaseUrl()}/Videos/${encodeURIComponent(source.itemId)}/stream?static=true&mediaSourceId=${encodeURIComponent(source.mediaSourceId)}&api_key=${encodeURIComponent(source.token)}`;
  const headers: Record<string, string> = {};
  if (opts.rangeHeader) headers.Range = opts.rangeHeader;
  return fetch(upstreamUrl, { method: opts.method, headers, signal: opts.signal });
}

function configureMasterPlaylistParams(
  params: URLSearchParams,
  ctx: { itemId: string; sessionKey: string; token: string },
  tracker: ActiveTranscodeTracker
): string {
  const allowHevc = params.get('allowHevc') === '1';
  params.delete('allowHevc');
  const audioIdx = params.get('audioStreamIndex');
  const safeAudio = audioIdx ? audioIdx.replace(/[^a-zA-Z0-9_-]/g, '') || 'none' : 'none';
  const codecKey = `${allowHevc ? 'hevc' : 'h264'}_aac`;
  const safeItemKey = ctx.itemId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 16) || 'item';
  const nonce = crypto.randomBytes(6).toString('hex');
  const deviceId = `yotsuba-clover-${ctx.sessionKey}`;
  const playSessionId = `yotsuba-${ctx.sessionKey}-${safeItemKey}-a${safeAudio}-${codecKey}-${nonce}`;

  tracker.startSession(ctx.sessionKey, ctx.token, { deviceId, playSessionId, itemId: ctx.itemId });
  params.set('VideoCodec', allowHevc ? 'hevc,h264' : 'h264');
  params.set('AudioCodec', 'aac,mp3');
  params.set('TranscodingMaxAudioChannels', '2');
  params.set('SegmentContainer', 'mp4');
  params.set('MinSegments', '1');
  applyVideoQuality(params, params.get('quality'), takeSourceVideo(params));
  params.delete('quality');
  if (params.has('subtitleStreamIndex')) params.set('SubtitleMethod', 'Encode');
  params.set('BreakOnNonKeyFrames', 'true');
  params.set('DeviceId', deviceId);
  params.set('PlaySessionId', playSessionId);
  return playSessionId;
}

/** Builds upstream Jellyfin HLS query params and starts tracking new master transcodes. */
export function buildHlsParams(
  query: Record<string, unknown>,
  ctx: { itemId: string; subPath: string; sessionKey: string; token: string },
  tracker: ActiveTranscodeTracker
): { params: URLSearchParams; startedPlaySessionId: string | null } {
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) {
    if (typeof v === 'string' && !TOKEN_PARAM.test(k)) params.set(k, v);
  }
  const startedPlaySessionId =
    MASTER_PLAYLIST.test(ctx.subPath)
      ? configureMasterPlaylistParams(params, ctx, tracker)
      : null;
  params.set('api_key', ctx.token);
  return { params, startedPlaySessionId };
}

/** Opens an HLS playlist or segment upstream from Jellyfin. */
export async function openHlsUpstream(
  jellyfin: JellyfinClient,
  target: { itemId: string; subPath: string; params: URLSearchParams; token: string },
  signal: AbortSignal
): Promise<globalThis.Response> {
  const safeUpstreamPath = target.subPath.split('/').map(encodeURIComponent).join('/');
  const upstreamUrl = `${jellyfin.getBaseUrl()}/Videos/${encodeURIComponent(target.itemId)}/${safeUpstreamPath}?${target.params.toString()}`;
  return fetch(upstreamUrl, {
    signal,
    headers: { Authorization: jellyfin.authHeader(target.token) },
  });
}

/** Fetches a converted text subtitle (.vtt or .ass) and optionally merges foreign lines. */
export async function fetchSubtitleStream(
  jellyfin: JellyfinClient,
  source: StreamSource,
  opts: { index: string; ext: 'vtt' | 'ass'; foreignQuery: unknown; signal: AbortSignal }
): Promise<{ ok: false; status: number } | { ok: true; text: string }> {
  const upstreamUrl = `${jellyfin.getBaseUrl()}/Videos/${encodeURIComponent(source.itemId)}/${encodeURIComponent(source.mediaSourceId)}/Subtitles/${encodeURIComponent(opts.index)}/0/Stream.${opts.ext}?api_key=${encodeURIComponent(source.token)}`;
  const upstream = await fetch(upstreamUrl, { signal: opts.signal });
  if (!upstream.ok) return { ok: false, status: upstream.status };

  let text = await upstream.text();
  const foreign = Number(opts.foreignQuery);
  if (opts.ext === 'vtt' && opts.foreignQuery && Number.isInteger(foreign) && foreign >= 0) {
    text = await jellyfin
      .getSubtitleText(source.token, source.itemId, source.mediaSourceId, foreign, 'vtt')
      .then((lines) => addForeignLines(text, lines))
      .catch(() => text);
  }
  return { ok: true, text };
}

/** Fetches a Trickplay sprite tile JPEG from Jellyfin. */
export async function fetchTrickplayTile(
  jellyfin: JellyfinClient,
  token: string,
  itemId: string,
  width: number,
  tileIndex: number
): Promise<{ ok: false; status: number } | { ok: true; contentType: string; buffer: Buffer }> {
  const upstreamUrl = `${jellyfin.getBaseUrl()}/Videos/${encodeURIComponent(itemId)}/Trickplay/${width}/${tileIndex}.jpg`;
  const upstream = await fetch(upstreamUrl, {
    headers: { Authorization: jellyfin.authHeader(token) },
    signal: AbortSignal.timeout(TRICKPLAY_TIMEOUT_MS),
  });
  if (!upstream.ok) return { ok: false, status: upstream.status };
  return {
    ok: true,
    contentType: upstream.headers.get('content-type') || 'image/jpeg',
    buffer: Buffer.from(await upstream.arrayBuffer()),
  };
}

/** Reports playback progress or stop state to Jellyfin. */
export async function postPlaybackProgress(
  jellyfin: JellyfinClient,
  token: string,
  payload: ProgressPayload & { stopped: boolean },
  signal: AbortSignal
): Promise<globalThis.Response> {
  const endpoint = payload.stopped ? '/Sessions/Playing/Stopped' : '/Sessions/Playing/Progress';
  return fetch(`${jellyfin.getBaseUrl()}${endpoint}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: jellyfin.authHeader(token),
    },
    body: JSON.stringify({
      ItemId: payload.itemId,
      MediaSourceId: payload.mediaSourceId || payload.itemId,
      PositionTicks: payload.positionTicks,
      IsPaused: payload.isPaused,
      PlayMethod: 'Transcode',
    }),
    signal,
  });
}
