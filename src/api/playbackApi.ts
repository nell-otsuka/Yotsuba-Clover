import { MediaItem } from '../types';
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
  language: string;
  codec: string;
  label: string;
  isDefault: boolean;
  isSignsOrForced?: boolean;
  vttUrl: string;
  assUrl: string;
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
  audioTracks: PlaybackAudioTrack[];
  subtitleTracks: PlaybackSubtitleTrack[];
  intro: { startSec: number; endSec: number } | null;
}

const DIRECT_VIDEO_CODECS = new Set(['h264', 'avc', 'hevc', 'h265', 'vp9', 'av1']);
const DIRECT_AUDIO_CODECS = new Set(['aac', 'mp3', 'opus', 'flac', 'vorbis']);

export function browserSupportsHevc(bitDepth = 8): boolean {
  if (typeof window === 'undefined' || typeof MediaSource === 'undefined') return false;
  const codec = bitDepth > 8 ? 'video/mp4; codecs="hvc1.2.4.L120.B0"' : 'video/mp4; codecs="hvc1.1.6.L93.B0"';
  try {
    return MediaSource.isTypeSupported(codec);
  } catch {
    return false;
  }
}

export function canDirectPlayInBrowser(
  info: PlaybackInfo,
  selectedAudioIndex?: number,
  hevcSupported = browserSupportsHevc(info.videoBitDepth || 8)
): boolean {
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
    const season = seasonNumber || item.resumeSeason || 1;
    const ep =
      (epNumber
        ? item.episodes.find((e) => (e.season || 1) === season && e.number === epNumber)
        : undefined) ||
      item.episodes.find((e) => e.downloaded) ||
      item.episodes[0];
    return ep?.jellyfinEpisodeId || null;
  }
  return item.jellyfinId || null;
}

export function buildHlsUrlWithAudio(
  hlsBaseUrl: string,
  audioIndex?: number,
  allowHevc = false
): string {
  const [base, query = ''] = hlsBaseUrl.split('?');
  const params = new URLSearchParams(query);
  if (audioIndex !== undefined) params.set('audioStreamIndex', String(audioIndex));
  params.set('allowHevc', allowHevc ? '1' : '0');
  return `${base}?${params.toString()}`;
}

export function pickPreferredAudioIndex(
  tracks: PlaybackAudioTrack[],
  preference: 'original' | 'english',
  isAnime: boolean
): number | undefined {
  if (tracks.length === 0) return undefined;
  if (preference === 'english') {
    const en = tracks.find((t) => /^(en|eng)/i.test(t.language));
    if (en) return en.index;
  } else if (isAnime) {
    const jp = tracks.find((t) => /^(ja|jpn)/i.test(t.language));
    if (jp) return jp.index;
  }
  return tracks.find((t) => t.isDefault)?.index ?? tracks[0].index;
}

export function pickPreferredSubtitleIndex(
  tracks: PlaybackSubtitleTrack[],
  preference: 'always-en' | 'forced' | 'off'
): number | null {
  if (preference === 'off' || tracks.length === 0) return null;
  const enTracks = tracks.filter(
    (t) => /^(en|eng)/i.test(t.language) || /english/i.test(t.label)
  );
  const pool = enTracks.length > 0 ? enTracks : tracks;
  const isSigns = (t: PlaybackSubtitleTrack) =>
    Boolean(t.isSignsOrForced) || /forced|signs|songs|lyrics/i.test(t.label);

  if (preference === 'forced') {
    const forced = pool.find(isSigns);
    return forced?.index ?? null;
  }

  // Always pick full dialogue English subtitles — never auto-select Signs & Songs
  const fullDialogue = pool.filter((t) => !isSigns(t) && !/sdh/i.test(t.label));
  const bestPool = fullDialogue.length > 0 ? fullDialogue : pool.filter((t) => !isSigns(t));
  const finalPool = bestPool.length > 0 ? bestPool : pool;

  const ass = finalPool.find((t) => t.codec === 'ass' || t.codec === 'ssa');
  if (ass) return ass.index;
  const srt = finalPool.find((t) => t.codec === 'subrip' || t.codec === 'srt' || t.codec === 'vtt');
  return srt?.index ?? finalPool[0]?.index ?? null;
}

export const playbackApi = {
  getInfo: (itemId: string) =>
    apiFetch<PlaybackInfo>(`/api/playback/${encodeURIComponent(itemId)}/info`),

  getNativeSource: (itemId: string, mediaSourceId: string) =>
    apiFetch<{ streamUrl: string }>(
      `/api/playback/${encodeURIComponent(itemId)}/native-source?mediaSourceId=${encodeURIComponent(mediaSourceId)}`
    ),

  reportProgress: (payload: {
    itemId: string;
    mediaSourceId?: string;
    positionSec: number;
    isPaused: boolean;
    stopped?: boolean;
  }) =>
    apiFetch<{ ok: boolean }>('/api/playback/progress', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  launchExternalMpv: (payload: { itemId: string; title: string; startSec?: number }) =>
    apiFetch<{ ok: boolean }>('/api/playback/external/mpv', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  launchExternalSyncplay: (payload: { itemId: string }) =>
    apiFetch<{ ok: boolean }>('/api/playback/external/syncplay', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
};
