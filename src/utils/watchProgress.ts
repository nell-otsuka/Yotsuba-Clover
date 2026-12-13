import { EpisodeItem, MediaItem, SavedWatchState } from '../types';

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
      lastPlayedAt: new Date().toISOString(),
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
    // A rewatch keeps its watched mark, like Jellyfin does
    return {
      ...ep,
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
    lastPlayedAt: new Date().toISOString(),
  };
}

/** The resume point a title shows. */
export function pickWatchFields(item: MediaItem): Partial<MediaItem> {
  return {
    resumeMinutes: item.resumeMinutes,
    resumeSeason: item.resumeSeason,
    resumeEpisode: item.resumeEpisode,
    lastPlayedAt: item.lastPlayedAt,
  };
}

/** Puts the watched marks and progress of `from` onto freshly loaded episodes. */
export function keepEpisodeProgress(
  episodes: EpisodeItem[] | undefined,
  from: EpisodeItem[] | undefined
): EpisodeItem[] | undefined {
  if (!episodes || !from) return episodes;
  const byKey = new Map(from.map((ep) => [`${ep.season || 1}:${ep.number}`, ep]));
  return episodes.map((ep) => {
    const old = byKey.get(`${ep.season || 1}:${ep.number}`);
    return old ? { ...ep, watched: old.watched, progressPct: old.progressPct } : ep;
  });
}

/** The library patch for what Jellyfin confirmed it saved. */
export function applySavedWatchState(item: MediaItem, saved: SavedWatchState): Partial<MediaItem> {
  const byId = new Map((saved.episodes || []).map((ep) => [ep.jellyfinEpisodeId, ep]));
  return {
    resumeMinutes: saved.resumeMinutes,
    resumeSeason: saved.resumeSeason,
    resumeEpisode: saved.resumeEpisode,
    lastPlayedAt: saved.lastPlayedAt,
    ...(item.episodes && saved.episodes
      ? {
          episodes: item.episodes.map((ep) => {
            const confirmed = ep.jellyfinEpisodeId ? byId.get(ep.jellyfinEpisodeId) : undefined;
            return confirmed
              ? { ...ep, watched: confirmed.watched, progressPct: confirmed.progressPct }
              : ep;
          }),
        }
      : {}),
  };
}
