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

/** Specials are watched on the side, so they never decide where a series goes on. */
function isRegularEpisode(episode: JellyfinItemDto): boolean {
  return (
    episode.LocationType !== 'Virtual' &&
    (episode.ParentIndexNumber ?? 1) > 0 &&
    episode.IndexNumber !== undefined
  );
}

function follows(next: JellyfinItemDto, previous: JellyfinItemDto): boolean {
  const seasons = (next.ParentIndexNumber ?? 1) - (previous.ParentIndexNumber ?? 1);
  const isNextNumber = next.IndexNumber! <= (previous.IndexNumberEnd ?? previous.IndexNumber!) + 1;
  // Some series keep counting through their seasons
  return seasons === 0 ? isNextNumber : seasons === 1 && (next.IndexNumber! <= 1 || isNextNumber);
}

/** The first unwatched episode after the one finished last, unless something is missing between. */
function findNextUp(
  episodes: JellyfinItemDto[]
): { finished: JellyfinItemDto; next: JellyfinItemDto } | undefined {
  const ordered = episodes
    .filter(isRegularEpisode)
    .sort(
      (a, b) =>
        (a.ParentIndexNumber ?? 1) - (b.ParentIndexNumber ?? 1) || a.IndexNumber! - b.IndexNumber!
    );
  let last = -1;
  ordered.forEach((ep, i) => {
    if (!ep.UserData?.Played) return;
    if (last < 0 || lastPlayedTime(ep) >= lastPlayedTime(ordered[last])) last = i;
  });
  if (last < 0) return undefined;
  for (let i = last + 1; i < ordered.length; i += 1) {
    if (!follows(ordered[i], ordered[i - 1])) return undefined;
    if (!ordered[i].UserData?.Played) return { finished: ordered[last], next: ordered[i] };
  }
  return undefined;
}

/**
 * Where a series goes on: at the episode in progress, or at the one after the last finished episode
 * when that was more recent. Without `resumeMinutes`, the episode starts from the beginning.
 */
export function seriesWatchState(
  episodes: JellyfinItemDto[],
  thresholds?: WatchThresholds,
  seriesItem?: JellyfinItemDto
): WatchState {
  const started = latestInProgress(episodes, thresholds);
  const allWatched = !episodes.some((ep) => isRegularEpisode(ep) && !ep.UserData?.Played);
  // Looking something up in a watched episode is only a rewatch once the whole series was watched
  const resumeEp = started && (!started.UserData?.Played || allWatched) ? started : undefined;
  const nextUp = findNextUp(episodes);

  if (nextUp && (!resumeEp || lastPlayedTime(nextUp.finished) > lastPlayedTime(resumeEp))) {
    const { finished, next } = nextUp;
    const lastPlayedAt = finished.UserData?.LastPlayedDate;
    if (isInProgress(next, thresholds)) {
      return { ...watchStateOf(next, true, thresholds), lastPlayedAt };
    }
    return {
      resumeSeason: next.ParentIndexNumber ?? 1,
      resumeEpisode: next.IndexNumber,
      lastPlayedAt,
    };
  }
  if (resumeEp) return watchStateOf(resumeEp, true, thresholds);
  const lastPlayedAt = latestPlayedDate(episodes, seriesItem?.UserData?.LastPlayedDate);
  return lastPlayedAt ? { lastPlayedAt } : {};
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
