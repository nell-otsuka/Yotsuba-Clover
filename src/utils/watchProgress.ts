import {
  DEFAULT_WATCH_THRESHOLDS,
  EpisodeItem,
  MediaItem,
  SavedWatchState,
  WatchThresholds,
} from '../types';
import type { MarkChoice } from '../api/libraryApi';
import { isMovieFormat } from './format';
import { findNextAfter, isRewatchOver } from './seasonOrder';
import { groupEpisodesBySeason, listSeen } from './seasons';

export interface WatchProgressUpdate {
  positionSec: number;
  durationSec: number;
  seasonNumber?: number;
  episodeNumber?: number;
}

/** Takes the resume point off a title. */
export const NO_RESUME_POINT = {
  resumeMinutes: undefined,
  resumeRuntimeMin: undefined,
  resumeSeason: undefined,
  resumeEpisode: undefined,
} satisfies Partial<MediaItem>;

/** Whether everything installed was seen, from the episodes that are loaded. */
export function areAllSeen(episodes: EpisodeItem[]): true | undefined {
  return listSeen(groupEpisodesBySeason(episodes)).isAll || undefined;
}

interface NormalizedProgress {
  safePos: number;
  safeDuration: number;
  pct: number;
  finished: boolean;
  belowMinResume: boolean;
  nowIso: string;
}

function normalizeProgress(
  positionSec: number,
  durationSec: number,
  thresholds: WatchThresholds
): NormalizedProgress {
  const safeDuration = Math.max(0, durationSec);
  const safePos = Math.max(0, Math.min(safeDuration || positionSec, positionSec));
  const pct = safeDuration > 0 ? (safePos / safeDuration) * 100 : 0;
  const finished = safeDuration > 0 && pct >= thresholds.maxResumePct;
  const belowMinResume =
    safeDuration <= 0 ||
    safePos <= 0 ||
    safeDuration < thresholds.minResumeDurationSeconds ||
    pct < thresholds.minResumePct;
  return {
    safePos,
    safeDuration,
    pct,
    finished,
    belowMinResume,
    nowIso: new Date().toISOString(),
  };
}

function applyMovieProgress(item: MediaItem, progress: NormalizedProgress): Partial<MediaItem> {
  const { safePos, safeDuration, finished, belowMinResume, nowIso } = progress;
  if (finished || belowMinResume || item.watched) {
    return {
      ...NO_RESUME_POINT,
      // The end of a movie is the end of its rewatch
      ...(finished ? { watched: true, rewatch: undefined } : {}),
      ...(finished || item.watched ? { lastPlayedAt: nowIso } : {}),
    };
  }
  return {
    resumeMinutes: Math.max(1, Math.round(safePos / 60)),
    resumeRuntimeMin: Math.max(1, Math.round(safeDuration / 60)),
    resumeSeason: undefined,
    resumeEpisode: undefined,
    lastPlayedAt: nowIso,
  };
}

function updateEpisodeEntry(ep: EpisodeItem, progress: NormalizedProgress): EpisodeItem {
  if (progress.finished) return { ...ep, watched: true, progressPct: undefined };
  if (progress.belowMinResume || ep.watched) return { ...ep, progressPct: undefined };
  return { ...ep, progressPct: Math.min(99, Math.max(1, Math.round(progress.pct))) };
}

function patchTargetEpisodes(
  episodes: EpisodeItem[] | undefined,
  targetSeason: number,
  targetEp: number,
  progress: NormalizedProgress
) {
  const isNamed = (ep: EpisodeItem) => (ep.season ?? 1) === targetSeason && ep.number === targetEp;
  const file = episodes?.find(isNamed)?.jellyfinEpisodeId;
  // Several episodes can share one file
  const isTarget = (ep: EpisodeItem) => (file ? ep.jellyfinEpisodeId === file : isNamed(ep));
  const updatedEpisodes = episodes?.map((ep) =>
    isTarget(ep) ? updateEpisodeEntry(ep, progress) : ep
  );
  // A watched episode stays watched, so the resume point does not move back to it
  const alreadyWatched = Boolean(episodes?.find(isTarget)?.watched);
  const patch = updatedEpisodes
    ? { episodes: updatedEpisodes, watched: areAllSeen(updatedEpisodes) }
    : {};
  return { updatedEpisodes, alreadyWatched, patch };
}

const goOnAt = (next: EpisodeItem | null): Partial<MediaItem> => ({
  ...NO_RESUME_POINT,
  ...(next ? { resumeSeason: next.season ?? 1, resumeEpisode: next.number } : {}),
});

function resolveClearedResumePatch(
  item: MediaItem,
  targetSeason: number,
  targetEp: number,
  belowMinResume: boolean,
  episodes: EpisodeItem[] = []
): Partial<MediaItem> {
  const clearsCurrent =
    item.resumeEpisode === undefined ||
    (item.resumeEpisode === targetEp && (item.resumeSeason ?? 1) === targetSeason);
  if (!clearsCurrent) return {};
  if (targetSeason === 0 && item.resumeEpisode !== undefined) {
    // A special was on the side, so the series goes on where it was
    return goOnAt(findNextAfter(episodes, targetSeason, targetEp, item.rewatch?.seasons));
  }
  if (belowMinResume && item.resumeEpisode !== undefined) {
    // Still the one to watch, from its beginning
    return { resumeMinutes: undefined, resumeRuntimeMin: undefined };
  }
  return NO_RESUME_POINT;
}

function applySeriesProgress(
  item: MediaItem,
  targetSeason: number,
  targetEp: number,
  progress: NormalizedProgress
): Partial<MediaItem> {
  const { updatedEpisodes, alreadyWatched, patch } = patchTargetEpisodes(
    item.episodes,
    targetSeason,
    targetEp,
    progress
  );
  if (progress.finished || progress.belowMinResume || alreadyWatched) {
    const again = item.rewatch?.seasons;
    const endsRewatch = progress.finished && isRewatchOver(updatedEpisodes, again);
    const nextUp =
      progress.finished && targetSeason > 0
        ? findNextAfter(updatedEpisodes, targetSeason, targetEp, endsRewatch ? undefined : again)
        : null;
    return {
      ...patch,
      ...(endsRewatch ? { rewatch: undefined } : {}),
      ...(nextUp
        ? goOnAt(nextUp)
        : resolveClearedResumePatch(item, targetSeason, targetEp, progress.belowMinResume, updatedEpisodes)),
      ...(progress.finished || alreadyWatched ? { lastPlayedAt: progress.nowIso } : {}),
    };
  }
  return {
    ...patch,
    resumeMinutes: Math.max(1, Math.round(progress.safePos / 60)),
    resumeRuntimeMin: Math.max(1, Math.round(progress.safeDuration / 60)),
    resumeSeason: targetSeason,
    resumeEpisode: targetEp,
    lastPlayedAt: progress.nowIso,
  };
}

/**
 * Computes the immediate local library patch after watching, seeking, or finishing
 * a movie or episode so the UI updates without waiting for a full page reload.
 */
export function applyWatchProgress(
  item: MediaItem,
  { positionSec, durationSec, seasonNumber, episodeNumber }: WatchProgressUpdate,
  thresholds: WatchThresholds = DEFAULT_WATCH_THRESHOLDS
): Partial<MediaItem> {
  const progress = normalizeProgress(positionSec, durationSec, thresholds);
  const isSeries =
    item.format === 'anime-series' || item.format === 'tv' || Boolean(item.episodes?.length);
  if (!isSeries) {
    return applyMovieProgress(item, progress);
  }
  return applySeriesProgress(item, seasonNumber ?? 1, episodeNumber ?? 1, progress);
}

/** The library patch for marking by hand, until the server answers. */
export function applyMark(item: MediaItem, choice: MarkChoice): Partial<MediaItem> {
  const { watched, season, episodes: chosen } = choice;
  if (isMovieFormat(item.format)) {
    return { ...NO_RESUME_POINT, watched: watched || undefined };
  }
  if (!item.episodes) return {};
  // Specials only count when there is nothing else
  const hasRegular = item.episodes.some((ep) => ep.downloaded && (ep.season ?? 1) > 0);
  const isChosen = (ep: EpisodeItem) => {
    const own = ep.season ?? 1;
    if (chosen) return chosen.some((c) => c.season === own && c.number === ep.number);
    return season === undefined ? own > 0 || !hasRegular : own === season;
  };
  const episodes = item.episodes.map((ep) =>
    ep.downloaded && isChosen(ep) ? { ...ep, watched, progressPct: undefined } : ep
  );
  return { episodes, watched: areAllSeen(episodes) };
}

/** How far the resume point is, in percent. 0 when that is not known. */
export function resumePercent(item: MediaItem): number {
  // The usual length of a series says nothing about this one episode
  const length = item.resumeRuntimeMin ?? (isMovieFormat(item.format) ? item.runtimeMin : 0);
  if (!item.resumeMinutes || !length) return 0;
  return Math.min(95, Math.max(2, Math.round((item.resumeMinutes / length) * 100)));
}

/** The resume point a title shows. */
export function pickWatchFields(item: MediaItem): Partial<MediaItem> {
  return {
    watched: item.watched,
    resumeMinutes: item.resumeMinutes,
    resumeRuntimeMin: item.resumeRuntimeMin,
    resumeSeason: item.resumeSeason,
    resumeEpisode: item.resumeEpisode,
    lastPlayedAt: item.lastPlayedAt,
    nextMissing: item.nextMissing,
    rewatch: item.rewatch,
  };
}

/** Puts the watched marks and progress of `from` onto freshly loaded episodes. */
export function keepEpisodeProgress(
  episodes: EpisodeItem[] | undefined,
  from: EpisodeItem[] | undefined
): EpisodeItem[] | undefined {
  if (!episodes || !from) return episodes;
  const byKey = new Map(from.map((ep) => [`${ep.season ?? 1}:${ep.number}`, ep]));
  return episodes.map((ep) => {
    const old = byKey.get(`${ep.season ?? 1}:${ep.number}`);
    return old ? { ...ep, watched: old.watched, progressPct: old.progressPct } : ep;
  });
}

/** The library patch for what Jellyfin confirmed it saved. */
export function applySavedWatchState(item: MediaItem, saved: SavedWatchState): Partial<MediaItem> {
  const byId = new Map((saved.episodes || []).map((ep) => [ep.jellyfinEpisodeId, ep]));
  return {
    watched: saved.watched,
    resumeMinutes: saved.resumeMinutes,
    resumeRuntimeMin: saved.resumeRuntimeMin,
    resumeSeason: saved.resumeSeason,
    resumeEpisode: saved.resumeEpisode,
    lastPlayedAt: saved.lastPlayedAt,
    nextMissing: saved.nextMissing,
    rewatch: saved.rewatch,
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
