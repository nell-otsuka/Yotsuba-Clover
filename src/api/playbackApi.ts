import { MediaItem, SavedWatchState } from '../types';
import { ORIGINAL_QUALITY } from '../utils/videoQuality';
import { apiFetch } from './client';

export interface PlaybackAudioTrack {
  index: number;
  language: string;
  codec?: string;
  label: string;
  isDefault: boolean;
}

export interface PlaybackSubtitleTrack {
  index: number;
  trackKey?: string;
  language: string;
  codec: string;
  label: string;
  isDefault: boolean;
  isExternal?: boolean;
  hidden?: boolean;
  isSignsOrForced?: boolean;
  /** Written for people who do not hear the sound. */
  isSdh?: boolean;
  vttUrl: string;
}

export interface PlaybackQuality {
  id: string;
  label: string;
  detail?: string;
}

export interface PlaybackTrickplay {
  width: number;
  height: number;
  tileWidth: number;
  tileHeight: number;
  thumbnailCount: number;
  intervalMs: number;
  tileBaseUrl: string;
}

export interface PlaybackInfo {
  itemId: string;
  mediaSourceId: string;
  title: string;
  videoCodec?: string;
  videoBitDepth?: number;
  container?: string;
  durationSec: number;
  resumeSec: number;
  directUrl: string;
  hlsBaseUrl: string;
  qualities: PlaybackQuality[];
  audioTracks: PlaybackAudioTrack[];
  subtitleTracks: PlaybackSubtitleTrack[];
  intro: { startSec: number; endSec: number } | null;
  outro: { startSec: number; endSec: number } | null;
  trickplay: PlaybackTrickplay | null;
}

const DIRECT_VIDEO_CODECS = new Set(['h264', 'avc', 'hevc', 'h265', 'vp9', 'av1']);
const DIRECT_AUDIO_CODECS = new Set(['aac', 'mp3', 'opus', 'flac', 'vorbis']);

export function browserSupportsHevc(bitDepth = 8): boolean {
  if (typeof window === 'undefined') return false;
  // iPhones only have the managed kind
  const source =
    (window as { ManagedMediaSource?: typeof MediaSource }).ManagedMediaSource ??
    window.MediaSource;
  if (!source) return false;
  const codec =
    bitDepth > 8 ? 'video/mp4; codecs="hvc1.2.4.L120.B0"' : 'video/mp4; codecs="hvc1.1.6.L93.B0"';
  try {
    return source.isTypeSupported(codec);
  } catch {
    return false;
  }
}

export function browserSupportsMkv(): boolean {
  if (typeof document === 'undefined') return false;
  try {
    const video = document.createElement('video');
    const support = video.canPlayType('video/x-matroska');
    return support === 'probably' || support === 'maybe';
  } catch {
    return false;
  }
}

export function canDirectPlayContainer(
  container: string | undefined,
  mkvSupported = browserSupportsMkv()
): boolean {
  const raw = (container || '').toLowerCase();
  if (!raw) return true;
  const tokens = raw
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean);
  if (tokens.some((t) => t === 'mp4' || t === 'm4v' || t === 'mov' || t === 'webm')) {
    return true;
  }
  if (tokens.some((t) => t === 'mkv' || t === 'matroska')) {
    return mkvSupported;
  }
  return false;
}

export function canDirectPlayInBrowser(
  info: PlaybackInfo,
  selectedAudioIndex?: number,
  hevcSupported = browserSupportsHevc(info.videoBitDepth || 8),
  mkvSupported = browserSupportsMkv()
): boolean {
  if (!canDirectPlayContainer(info.container, mkvSupported)) return false;
  const vCodec = (info.videoCodec || '').toLowerCase();
  if (!DIRECT_VIDEO_CODECS.has(vCodec)) return false;
  // Browsers cannot hardware-decode Hi10P (10-bit H.264)
  if ((vCodec === 'h264' || vCodec === 'avc') && (info.videoBitDepth || 8) > 8) {
    return false;
  }
  // Only Direct Play HEVC if this browser's MSE actually supports HEVC (avoids infinite hang)
  if ((vCodec === 'hevc' || vCodec === 'h265') && !hevcSupported) {
    return false;
  }

  if (info.audioTracks.length === 0) return true;
  const defaultAudio = info.audioTracks.find((a) => a.isDefault) || info.audioTracks[0];
  const chosenAudio =
    selectedAudioIndex !== undefined
      ? info.audioTracks.find((a) => a.index === selectedAudioIndex) || defaultAudio
      : defaultAudio;

  // HTML5 <video> cannot switch non-default audio streams inside a single MKV container
  if (info.audioTracks.length > 1 && chosenAudio.index !== defaultAudio.index) {
    return false;
  }

  const aCodec = (chosenAudio.codec || '').toLowerCase();
  return !aCodec || DIRECT_AUDIO_CODECS.has(aCodec);
}

export function resolvePlayableJellyfinId(
  item: MediaItem,
  epNumber?: number,
  seasonNumber?: number
): string | null {
  if (item.episodes && item.episodes.length > 0) {
    if (epNumber !== undefined && epNumber > 0) {
      const season = seasonNumber ?? item.resumeSeason ?? 1;
      const ep = item.episodes.find((e) => (e.season ?? 1) === season && e.number === epNumber);
      return ep?.jellyfinEpisodeId || null;
    }
    const ep = item.episodes.find((e) => e.downloaded) || item.episodes[0];
    return ep?.jellyfinEpisodeId || null;
  }
  return item.jellyfinId || null;
}

export function buildHlsUrlWithAudio(
  hlsBaseUrl: string,
  audioIndex?: number,
  allowHevc = false,
  quality = ORIGINAL_QUALITY
): string {
  const [base, query = ''] = hlsBaseUrl.split('?');
  const params = new URLSearchParams(query);
  if (audioIndex !== undefined) params.set('audioStreamIndex', String(audioIndex));
  params.set('allowHevc', allowHevc ? '1' : '0');
  params.set('quality', quality);
  return `${base}?${params.toString()}`;
}

export function pickPreferredAudioIndex(
  tracks: PlaybackAudioTrack[],
  isAnime: boolean
): number | undefined {
  if (tracks.length === 0) return undefined;
  if (isAnime) {
    const jp = tracks.find((t) => /^(ja|jpn)/i.test(t.language));
    if (jp) return jp.index;
  }
  return tracks.find((t) => t.isDefault)?.index ?? tracks[0].index;
}

export function pickPreferredSubtitleIndex(
  tracks: PlaybackSubtitleTrack[],
  preference: 'always-en' | 'off'
): number | null {
  if (preference === 'off') return null;
  return tracks.find((t) => !t.hidden)?.index ?? null;
}

export interface ProgressReport {
  itemId: string;
  mediaSourceId?: string;
  positionSec: number;
  isPaused: boolean;
  stopped?: boolean;
}

export const playbackApi = {
  getInfo: (itemId: string) =>
    apiFetch<PlaybackInfo>(`/api/playback/${encodeURIComponent(itemId)}/info`),

  getNativeSource: (itemId: string, mediaSourceId?: string) => {
    const query = mediaSourceId ? `?mediaSourceId=${encodeURIComponent(mediaSourceId)}` : '';
    return apiFetch<{ streamPath: string }>(
      `/api/playback/${encodeURIComponent(itemId)}/native-source${query}`
    );
  },

  /** Saves the position in Jellyfin. A stop answers with what Jellyfin saved for the title. */
  reportProgress: (payload: ProgressReport) =>
    apiFetch<{ ok: boolean; saved?: SavedWatchState }>('/api/playback/progress', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
};
