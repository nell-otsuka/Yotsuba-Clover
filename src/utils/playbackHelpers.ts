import type { PlaybackInfo, PlaybackSubtitleTrack } from '../api/playbackApi';
import type { MediaItem } from '../types';
import type { SeasonGroup } from './seasons';
import { ORIGINAL_QUALITY } from './videoQuality';

const DIRECT_VIDEO_CODECS = new Set(['h264', 'avc', 'hevc', 'h265', 'vp9', 'av1']);
const DIRECT_AUDIO_CODECS = new Set(['aac', 'mp3', 'opus', 'flac', 'vorbis']);
/** A position this old may have been passed on another device since. */
const FRESH_MS = 60_000;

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

function browserSupportsMkv(): boolean {
  if (typeof document === 'undefined') return false;
  try {
    const video = document.createElement('video');
    const support = video.canPlayType('video/x-matroska');
    return support === 'probably' || support === 'maybe';
  } catch {
    return false;
  }
}

function canDirectPlayContainer(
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

function canDirectPlayAudio(info: PlaybackInfo, selectedAudioIndex?: number): boolean {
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
  return canDirectPlayAudio(info, selectedAudioIndex);
}

export function resolvePlayableJellyfinId(
  item: MediaItem,
  epNumber?: number,
  seasonNumber?: number
): string | null {
  if (item.episodes && item.episodes.length > 0) {
    if (epNumber !== undefined) {
      const season = seasonNumber ?? item.resumeSeason ?? 1;
      const ep = item.episodes.find((e) => (e.season ?? 1) === season && e.number === epNumber);
      // 0 also stands for an episode that was not picked yet
      if (ep || epNumber > 0) return ep?.jellyfinEpisodeId || null;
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
  quality = ORIGINAL_QUALITY,
  pictureSubtitleIndex?: number
): string {
  const [base, query = ''] = hlsBaseUrl.split('?');
  const params = new URLSearchParams(query);
  if (audioIndex !== undefined) params.set('audioStreamIndex', String(audioIndex));
  params.set('allowHevc', allowHevc ? '1' : '0');
  params.set('quality', quality);
  if (pictureSubtitleIndex !== undefined) {
    params.set('subtitleStreamIndex', String(pictureSubtitleIndex));
  }
  return `${base}?${params.toString()}`;
}

export function describeFailure(status: number | undefined): string {
  if (status === 404) return 'The file of this video was not found';
  if (status === 503) return 'Jellyfin does not answer';
  return status ? 'Jellyfin could not play this video' : 'Yotsuba does not answer';
}

/** Returns true when playback progress should be flushed on pause, pagehide, or teardown. */
export function shouldFlushProgress(state: {
  positionSec: number;
  playbackStarted: boolean;
  explicitSeek: boolean;
  stoppedReported: boolean;
  /** What the server knows already. */
  reported?: { sec: number; at: number } | null;
}): boolean {
  if (state.stoppedReported) return false;
  const { reported, positionSec } = state;
  // A tab left open must not take the title back to where it was paused days ago
  if (reported && Math.abs(positionSec - reported.sec) < 1 && Date.now() - reported.at > FRESH_MS) {
    return false;
  }
  return state.positionSec > 1 || state.playbackStarted || state.explicitSeek;
}

export function shouldAcceptMediaEvent(
  playableJellyfinId: string | null | undefined,
  loadedId: string | null | undefined,
  eventItemId?: string
): boolean {
  if (!playableJellyfinId || !loadedId || loadedId !== playableJellyfinId) return false;
  if (eventItemId !== undefined && eventItemId !== playableJellyfinId) return false;
  return true;
}

export function resolveRefreshedSubtitleIndex(
  prevSubIdx: number | null,
  subtitleTracks: PlaybackSubtitleTrack[],
  /** What is chosen by itself, or null for none. */
  usual: number | null,
  prevTrackKey?: string,
  prevHadVisibleTracks?: boolean
): number | null {
  if (prevSubIdx === null) {
    return prevHadVisibleTracks === false ? usual : null;
  }
  if (prevTrackKey) {
    const byKey = subtitleTracks.find((t) => t.trackKey === prevTrackKey && !t.hidden);
    return byKey ? byKey.index : usual;
  }
  const stillVisible = subtitleTracks.some((t) => t.index === prevSubIdx && !t.hidden);
  return stillVisible ? prevSubIdx : usual;
}

export function versionedSubtitleTrack(
  track: PlaybackSubtitleTrack,
  subtitlesVersion: number
): PlaybackSubtitleTrack {
  if (subtitlesVersion <= 0) return track;
  if (!track.vttUrl) return track;
  const sep = track.vttUrl.includes('?') ? '&' : '?';
  return { ...track, vttUrl: `${track.vttUrl}${sep}v=${subtitlesVersion}` };
}

export function computeWatchedPct(opts: {
  hasChosenInfo: boolean;
  progressDirty: boolean;
  currentTime: number;
  durationSec: number;
}): number {
  if (!opts.hasChosenInfo || !opts.progressDirty || opts.durationSec <= 60) return 0;
  return (opts.currentTime / opts.durationSec) * 100;
}

export function resolveInitialSeason(opts: {
  initialSeason?: number;
  resumeSeason?: number;
  firstDownloadedSeason?: number;
}): number {
  return opts.initialSeason ?? opts.resumeSeason ?? opts.firstDownloadedSeason ?? 1;
}

export function resolveInitialEpisode(
  seasonGroups: SeasonGroup[],
  season: number,
  opts: { initialEpisode?: number; resumeEpisode?: number }
): number {
  if (opts.initialEpisode !== undefined) return opts.initialEpisode;
  if (opts.resumeEpisode !== undefined) return opts.resumeEpisode;
  const group = seasonGroups.find((g) => g.seasonNum === season);
  const picked =
    group?.episodes.find((e) => e.downloaded && !e.watched)?.number ??
    group?.episodes.find((e) => e.downloaded)?.number ??
    group?.episodes[0]?.number;
  if (picked !== undefined) return picked;
  return seasonGroups.length > 0 ? 1 : 0;
}
