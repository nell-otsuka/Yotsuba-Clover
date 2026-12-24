import { JellyfinClient, JellyfinItemDto, WatchThresholds } from './jellyfinClient.js';

const TICKS_PER_SECOND = 10_000_000;
const TICKS_PER_MINUTE = 600_000_000;

/** Where a movie or series resumes. Includes lastPlayedAt even after completion. */
export interface WatchState {
  resumeMinutes?: number;
  /** Length of what is resumed: the movie or that one episode. */
  resumeRuntimeMin?: number;
  resumeSeason?: number;
  resumeEpisode?: number;
  /** When the title or resume point was last played (ISO time), for ordering and history. */
  lastPlayedAt?: string;
}

function positionTicks(item: JellyfinItemDto): number {
  return item.UserData?.PlaybackPositionTicks || 0;
}

/**
 * A movie or episode is in progress whenever Jellyfin holds a resumable position for it, even if
 * it was watched before: that is a rewatch. When thresholds are provided, positions outside
 * Jellyfin's min/max resume thresholds or below the minimum duration are not considered in progress.
 */
export function isInProgress(item: JellyfinItemDto, thresholds?: WatchThresholds): boolean {
  const pos = positionTicks(item);
  if (pos <= 0) return false;
  if (!thresholds) return true;
  const runtime = item.RunTimeTicks || 0;
  if (runtime <= 0) return true;
  const durationSec = runtime / TICKS_PER_SECOND;
  const pct = (pos / runtime) * 100;
  if (durationSec < thresholds.minResumeDurationSeconds) return false;
  if (pct < thresholds.minResumePct) return false;
  if (pct >= thresholds.maxResumePct) return false;
  return true;
}

function lastPlayedTime(item: JellyfinItemDto): number {
  const time = Date.parse(item.UserData?.LastPlayedDate || '');
  return Number.isNaN(time) ? 0 : time;
}

function latestPlayedDate(items: JellyfinItemDto[], fallback?: string): string | undefined {
  let bestDate: string | undefined;
  let bestMs = 0;
  for (const item of items) {
    const raw = item.UserData?.LastPlayedDate;
    if (!raw) continue;
    const ms = Date.parse(raw);
    if (Number.isFinite(ms) && ms >= bestMs) {
      bestMs = ms;
      bestDate = raw;
    } else if (!bestDate && !Number.isFinite(ms)) {
      bestDate = raw;
    }
  }
  if (fallback) {
    const fallbackMs = Date.parse(fallback);
    if (!bestDate || (Number.isFinite(fallbackMs) && fallbackMs > bestMs)) {
      bestDate = fallback;
    }
  }
  return bestDate;
}

/** The in-progress item played most recently, or undefined. Unwatched ones go before rewatches. */
export function latestInProgress(
  items: JellyfinItemDto[],
  thresholds?: WatchThresholds
): JellyfinItemDto | undefined {
  let latest: JellyfinItemDto | undefined;
  for (const item of items) {
    if (!isInProgress(item, thresholds)) continue;
    const rewatch = Boolean(item.UserData?.Played);
    const latestIsRewatch = Boolean(latest?.UserData?.Played);
    if (
      !latest ||
      (rewatch === latestIsRewatch
        ? lastPlayedTime(item) > lastPlayedTime(latest)
        : latestIsRewatch)
    ) {
      latest = item;
    }
  }
  return latest;
}

/** How far into an episode the saved position is, in percent, or undefined. */
export function progressPercent(
  item: JellyfinItemDto,
  thresholds?: WatchThresholds
): number | undefined {
  if (!isInProgress(item, thresholds)) return undefined;
  const pos = positionTicks(item);
  if (pos <= 0 || !item.RunTimeTicks) return undefined;
  return Math.min(99, Math.max(1, Math.round((pos / item.RunTimeTicks) * 100)));
}

/** Resume point of a movie, or of one episode standing in for its series. */
export function watchStateOf(
  item: JellyfinItemDto | undefined,
  isEpisode = false,
  thresholds?: WatchThresholds
): WatchState {
  if (!item) return {};
  const lastPlayedAt = item.UserData?.LastPlayedDate || undefined;
  if (!isInProgress(item, thresholds)) {
    return lastPlayedAt ? { lastPlayedAt } : {};
  }
  return {
    resumeMinutes: Math.max(1, Math.round(positionTicks(item) / TICKS_PER_MINUTE)),
    ...(item.RunTimeTicks
      ? { resumeRuntimeMin: Math.max(1, Math.round(item.RunTimeTicks / TICKS_PER_MINUTE)) }
      : {}),
    ...(isEpisode
      ? { resumeSeason: item.ParentIndexNumber ?? 1, resumeEpisode: item.IndexNumber ?? 1 }
      : {}),
    lastPlayedAt,
  };
}

/**
 * Looking something up in a watched episode must not move the resume point back to it. A rewatch
 * only counts once the whole series was watched.
 */
export function canResumeSeriesAt(episode: JellyfinItemDto, unwatchedCount: number): boolean {
  return !episode.UserData?.Played || unwatchedCount === 0;
}

/** A series resumes at its most recently played episode that is still in progress. */
export function seriesWatchState(
  episodes: JellyfinItemDto[],
  thresholds?: WatchThresholds,
  seriesItem?: JellyfinItemDto
): WatchState {
  const resumeEp = latestInProgress(episodes, thresholds);
  const unwatchedCount = episodes.filter((ep) => !ep.UserData?.Played).length;
  if (resumeEp && canResumeSeriesAt(resumeEp, unwatchedCount)) {
    return watchStateOf(resumeEp, true, thresholds);
  }
  const lastPlayedAt = latestPlayedDate(episodes, seriesItem?.UserData?.LastPlayedDate);
  return lastPlayedAt ? { lastPlayedAt } : {};
}

/** The most recently played in-progress episode of each series, by series id. */
export function latestEpisodeBySeries(
  items: JellyfinItemDto[],
  thresholds?: WatchThresholds
): Map<string, JellyfinItemDto> {
  const bySeries = new Map<string, JellyfinItemDto[]>();
  for (const item of items) {
    if (!item.SeriesId) continue;
    bySeries.set(item.SeriesId, [...(bySeries.get(item.SeriesId) || []), item]);
  }
  const latest = new Map<string, JellyfinItemDto>();
  for (const [seriesId, episodes] of bySeries) {
    const episode = latestInProgress(episodes, thresholds);
    if (episode) latest.set(seriesId, episode);
  }
  return latest;
}

export interface SavedWatchState extends WatchState {
  /** Library id of the movie or series (`jf-<id>`). */
  id: string;
  /** Watched state of every episode, for a series. */
  episodes?: { jellyfinEpisodeId: string; watched: boolean; progressPct?: number }[];
}

type WatchStateReader = Pick<JellyfinClient, 'getItem' | 'getSeriesEpisodes'>;

/** Reads back what Jellyfin saved for the movie or series that `itemId` belongs to. */
export async function readSavedWatchState(
  jellyfin: WatchStateReader,
  userId: string,
  token: string,
  itemId: string,
  thresholds?: WatchThresholds
): Promise<SavedWatchState> {
  const item = await jellyfin.getItem(userId, token, itemId);
  if (!item.SeriesId) return { id: `jf-${item.Id}`, ...watchStateOf(item, false, thresholds) };

  const episodes = await jellyfin.getSeriesEpisodes(userId, token, item.SeriesId);
  return {
    id: `jf-${item.SeriesId}`,
    ...seriesWatchState(episodes, thresholds),
    episodes: episodes.map((ep) => ({
      jellyfinEpisodeId: ep.Id,
      watched: Boolean(ep.UserData?.Played),
      progressPct: progressPercent(ep, thresholds),
    })),
  };
}
