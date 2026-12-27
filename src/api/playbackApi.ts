import type { SavedWatchState } from '../types';
import { apiFetch } from './client';

export interface PlaybackAudioTrack {
  index: number;
  language: string;
  codec?: string;
  label: string;
  isDefault: boolean;
  /** A commentary or a description of the picture. */
  isExtra?: boolean;
  /** Its place in the file among the audio, from 1. */
  trackInFile?: number;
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
  /** Pictures instead of text, which the server puts on the video. */
  isPicture?: boolean;
  /** Its place in the file among the subtitles, from 1. Not for one in a file of its own. */
  trackInFile?: number;
  /** The track with the foreign lines this one leaves out. */
  foreignIndex?: number;
  vttUrl: string | null;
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
  /** How many subtitles are in the video file itself. */
  subtitlesInFile?: number;
  recap?: { startSec: number; endSec: number } | null;
  intro: { startSec: number; endSec: number } | null;
  outro: { startSec: number; endSec: number } | null;
  trickplay: PlaybackTrickplay | null;
}

const SAME_LANGUAGE: Record<string, string> = {
  jp: 'ja',
  cn: 'zh',
  yue: 'zh',
  cmn: 'zh',
  nb: 'no',
};

/** Files say `jpn` or `ger` where TMDB says `ja` or `de`. */
function shortLanguage(code: string): string {
  let short = code.toLowerCase();
  try {
    short = Intl.getCanonicalLocales(code)[0].split('-')[0];
  } catch {
    // Not a language code, so it only matches itself
  }
  return SAME_LANGUAGE[short] ?? short;
}

/** The original language, or what the file starts with when that is not known or not in it. */
export function pickPreferredAudioIndex(
  tracks: PlaybackAudioTrack[],
  originalLanguage?: string
): number | undefined {
  const plain = tracks.filter((t) => !t.isExtra);
  const choices = plain.length > 0 ? plain : tracks;
  const original = originalLanguage
    ? choices.filter((t) => shortLanguage(t.language) === shortLanguage(originalLanguage))
    : [];
  const best = original.length > 0 ? original : choices;
  return (best.find((t) => t.isDefault) ?? best[0])?.index;
}

/**
 * Full subtitles in the chosen language, or ones that do not say their language. Never only signs,
 * songs or foreign lines, and never another language.
 */
export function pickPreferredSubtitleIndex(
  tracks: PlaybackSubtitleTrack[],
  preference: 'on' | 'off',
  languages: string[]
): number | null {
  if (preference === 'off') return null;
  const full = tracks.filter((t) => !t.hidden && !t.isSignsOrForced);
  const wanted = new Set(languages.map(shortLanguage));
  const best =
    full.find((t) => wanted.has(shortLanguage(t.language))) ??
    full.find((t) => t.language === 'und');
  return best?.index ?? null;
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
  reportProgress: (payload: ProgressReport, init?: RequestInit) =>
    apiFetch<{ ok: boolean; saved?: SavedWatchState }>('/api/playback/progress', {
      method: 'POST',
      body: JSON.stringify(payload),
      ...init,
    }),
};
