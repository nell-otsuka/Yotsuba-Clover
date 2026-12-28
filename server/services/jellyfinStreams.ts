import { DEFAULT_WATCH_THRESHOLDS, JellyfinError } from './jellyfinTypes.js';
import type { JellyfinTransport, WatchThresholds } from './jellyfinTypes.js';

const SPEECH_AUDIO_TIMEOUT_MS = 10 * 60_000;

async function* readWebStream(stream: ReadableStream<Uint8Array>): AsyncIterable<Uint8Array> {
  const reader = stream.getReader();
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) return;
      if (value) yield value;
    }
  } finally {
    // Whoever stops reading early does not need the rest
    await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}

function readThreshold(value: unknown, fallback: number, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

export async function fetchPlaybackThresholds(
  transport: JellyfinTransport,
  apiKey: string
): Promise<WatchThresholds | null> {
  try {
    const res = await transport.request(`${transport.baseUrl()}/System/Configuration`, {
      headers: { Authorization: transport.authHeader(apiKey) },
      signal: AbortSignal.timeout(5_000),
    });
    if (!res.ok) return null;
    const raw = (await res.json()) as Record<string, unknown> | null;
    const data = raw && typeof raw === 'object' ? raw : {};
    return {
      minResumePct: readThreshold(data.MinResumePct, DEFAULT_WATCH_THRESHOLDS.minResumePct, 0, 100),
      maxResumePct: readThreshold(data.MaxResumePct, DEFAULT_WATCH_THRESHOLDS.maxResumePct, 0, 100),
      minResumeDurationSeconds: readThreshold(
        data.MinResumeDurationSeconds,
        DEFAULT_WATCH_THRESHOLDS.minResumeDurationSeconds,
        0,
        Number.MAX_SAFE_INTEGER
      ),
    };
  } catch {
    return null;
  }
}

export async function openSpeechAudio(
  transport: JellyfinTransport,
  apiKey: string,
  itemId: string,
  mediaSourceId: string,
  sampleRate: number
): Promise<AsyncIterable<Uint8Array>> {
  const params = new URLSearchParams({
    static: 'false',
    mediaSourceId,
    audioCodec: 'pcm_s16le',
    audioChannels: '1',
    audioSampleRate: String(sampleRate),
  });
  const res = await fetch(
    `${transport.baseUrl()}/Audio/${encodeURIComponent(itemId)}/stream.wav?${params.toString()}`,
    {
      headers: { Authorization: transport.authHeader(apiKey) },
      signal: AbortSignal.timeout(SPEECH_AUDIO_TIMEOUT_MS),
    }
  );
  if (!res.ok || !res.body) {
    throw new JellyfinError(`Jellyfin has a problem (${res.status})`, res.status);
  }
  return readWebStream(res.body);
}

export async function getSubtitleText(
  transport: JellyfinTransport,
  token: string,
  itemId: string,
  mediaSourceId: string,
  index: number,
  format: 'vtt' | 'srt' | 'ass'
): Promise<string> {
  const res = await transport.request(
    `${transport.baseUrl()}/Videos/${encodeURIComponent(itemId)}/${encodeURIComponent(mediaSourceId)}/Subtitles/${index}/0/Stream.${format}`,
    { headers: { Authorization: transport.authHeader(token) } }
  );
  if (!res.ok) throw new JellyfinError(`Jellyfin has a problem (${res.status})`, res.status);
  return res.text();
}

export async function callLibraries<T>(
  transport: JellyfinTransport,
  token: string,
  method: 'GET' | 'POST' | 'DELETE',
  path: string,
  query: Record<string, string> = {},
  body?: unknown
): Promise<T> {
  const res = await transport
    .request(`${transport.baseUrl()}${path}?${new URLSearchParams(query)}`, {
      method,
      headers: { 'Content-Type': 'application/json', Authorization: transport.authHeader(token) },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    .catch(() => {
      throw new JellyfinError('Jellyfin does not answer', 502);
    });
  if (!res.ok) throw new JellyfinError('Jellyfin did not accept this', res.status);
  const text = await res.text();
  return (text ? JSON.parse(text) : null) as T;
}

export async function refreshLibrary(transport: JellyfinTransport, token: string): Promise<void> {
  const res = await transport.request(`${transport.baseUrl()}/Library/Refresh`, {
    method: 'POST',
    headers: { Authorization: transport.authHeader(token) },
  });
  if (!res.ok) throw new Error(`Jellyfin scan failed (${res.status})`);
}

export async function refreshItem(
  transport: JellyfinTransport,
  token: string,
  itemId: string
): Promise<void> {
  const params = new URLSearchParams({
    MetadataRefreshMode: 'FullRefresh',
    ImageRefreshMode: 'Default',
    ReplaceAllMetadata: 'false',
    ReplaceAllImages: 'false',
  });
  await transport
    .request(`${transport.baseUrl()}/Items/${encodeURIComponent(itemId)}/Refresh?${params.toString()}`, {
      method: 'POST',
      headers: { Authorization: transport.authHeader(token) },
    })
    .catch(() => undefined);
}

export async function setPlayed(
  transport: JellyfinTransport,
  userId: string,
  token: string,
  itemId: string,
  playedAt: string | null
): Promise<void> {
  const query = playedAt ? `?datePlayed=${encodeURIComponent(playedAt)}` : '';
  const res = await transport.request(
    `${transport.baseUrl()}/Users/${encodeURIComponent(userId)}/PlayedItems/${encodeURIComponent(itemId)}${query}`,
    {
      method: playedAt ? 'POST' : 'DELETE',
      headers: { Authorization: transport.authHeader(token) },
    }
  );
  if (!res.ok) throw new JellyfinError(`Jellyfin has a problem (${res.status})`, res.status);
}
