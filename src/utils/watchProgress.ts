import { MediaItem } from '../types';

export interface WatchProgressUpdate {
  positionSec: number;
  durationSec: number;
  seasonNumber?: number;
  episodeNumber?: number;
}

/** Matches Jellyfin's default 90% played threshold. */
const FINISHED_PCT = 90;
const MIN_RESUME_SEC = 5;

/**
 * Computes the immediate local library patch after watching, seeking, or finishing
 * a movie or episode so the UI updates without waiting for a full page reload.
 */
export function applyWatchProgress(
  item: MediaItem,
  { positionSec, durationSec, seasonNumber, episodeNumber }: WatchProgressUpdate
): Partial<MediaItem> {
  const safeDuration = Math.max(0, durationSec);
  const safePos = Math.max(0, Math.min(safeDuration || positionSec, positionSec));
  const pct = safeDuration > 0 ? (safePos / safeDuration) * 100 : 0;
  const finished =
    safeDuration > 0 && (pct >= FINISHED_PCT || (safeDuration > 60 && safePos >= safeDuration - 15));
  const nearStart = safePos < MIN_RESUME_SEC;

  const isSeries =
    item.format === 'anime-series' || item.format === 'tv' || Boolean(item.episodes?.length);

  if (!isSeries) {
    if (finished || nearStart) {
      return {
        resumeMinutes: undefined,
        resumeSeason: undefined,
        resumeEpisode: undefined,
      };
    }
    return {
      resumeMinutes: Math.max(1, Math.round(safePos / 60)),
      resumeSeason: undefined,
      resumeEpisode: undefined,
    };
  }

  const targetSeason = seasonNumber || 1;
  const targetEp = episodeNumber || 1;
  const updatedEpisodes = item.episodes?.map((ep) => {
    if ((ep.season || 1) !== targetSeason || ep.number !== targetEp) return ep;
    if (finished) {
      return { ...ep, watched: true, progressPct: undefined };
    }
    if (nearStart) {
      return { ...ep, progressPct: undefined };
    }
    return {
      ...ep,
      watched: false,
      progressPct: Math.min(95, Math.max(1, Math.round(pct))),
    };
  });

  if (finished || nearStart) {
    const clearsCurrentResume =
      !item.resumeEpisode ||
      (item.resumeEpisode === targetEp && (item.resumeSeason || 1) === targetSeason);
    return {
      ...(updatedEpisodes ? { episodes: updatedEpisodes } : {}),
      ...(clearsCurrentResume
        ? { resumeMinutes: undefined, resumeSeason: undefined, resumeEpisode: undefined }
        : {}),
    };
  }

  return {
    ...(updatedEpisodes ? { episodes: updatedEpisodes } : {}),
    resumeMinutes: Math.max(1, Math.round(safePos / 60)),
    resumeSeason: targetSeason,
    resumeEpisode: targetEp,
  };
}
