import { JellyfinClient, JellyfinItemDto } from './jellyfinClient.js';

const TICKS_PER_MINUTE = 600_000_000;

/** Where a movie or series resumes. Empty when nothing is in progress. */
export interface WatchState {
  resumeMinutes?: number;
  resumeSeason?: number;
  resumeEpisode?: number;
  /** When the resume point was last played (ISO time), for ordering Continue Watching. */
  lastPlayedAt?: string;
}

function positionTicks(item: JellyfinItemDto): number {
  return item.UserData?.PlaybackPositionTicks || 0;
}

/**
 * A movie or episode is in progress whenever Jellyfin holds a position for it, even if it was
 * watched before: that is a rewatch. Jellyfin clears the position itself when one is finished.
 */
export function isInProgress(item: JellyfinItemDto): boolean {
  return positionTicks(item) > 0;
}

function lastPlayedTime(item: JellyfinItemDto): number {
  const time = Date.parse(item.UserData?.LastPlayedDate || '');
  return Number.isNaN(time) ? 0 : time;
}

/** The in-progress item played most recently, or undefined. */
export function latestInProgress(items: JellyfinItemDto[]): JellyfinItemDto | undefined {
  let latest: JellyfinItemDto | undefined;
  for (const item of items) {
    if (!isInProgress(item)) continue;
    if (!latest || lastPlayedTime(item) > lastPlayedTime(latest)) latest = item;
  }
  return latest;
}

/** How far into an episode the saved position is, in percent, or undefined. */
export function progressPercent(item: JellyfinItemDto): number | undefined {
  const pos = positionTicks(item);
  if (pos <= 0 || !item.RunTimeTicks) return undefined;
  return Math.min(95, Math.max(1, Math.round((pos / item.RunTimeTicks) * 100)));
}

/** Resume point of a movie, or of one episode standing in for its series. */
export function watchStateOf(item: JellyfinItemDto | undefined, isEpisode = false): WatchState {
  if (!item || !isInProgress(item)) return {};
  return {
    resumeMinutes: Math.max(1, Math.round(positionTicks(item) / TICKS_PER_MINUTE)),
    ...(isEpisode
      ? { resumeSeason: item.ParentIndexNumber || 1, resumeEpisode: item.IndexNumber || 1 }
      : {}),
    lastPlayedAt: item.UserData?.LastPlayedDate || undefined,
  };
}

/** A series resumes at its most recently played episode that is still in progress. */
export function seriesWatchState(episodes: JellyfinItemDto[]): WatchState {
  return watchStateOf(latestInProgress(episodes), true);
}

/** The most recently played in-progress episode of each series, by series id. */
export function latestEpisodeBySeries(items: JellyfinItemDto[]): Map<string, JellyfinItemDto> {
  const bySeries = new Map<string, JellyfinItemDto[]>();
  for (const item of items) {
    if (!item.SeriesId) continue;
    bySeries.set(item.SeriesId, [...(bySeries.get(item.SeriesId) || []), item]);
  }
  const latest = new Map<string, JellyfinItemDto>();
  for (const [seriesId, episodes] of bySeries) {
    const episode = latestInProgress(episodes);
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
): Promise<SavedWatchState> {
  const item = await jellyfin.getItem(userId, token, itemId);
  if (!item.SeriesId) return { id: `jf-${item.Id}`, ...watchStateOf(item) };

  const episodes = await jellyfin.getSeriesEpisodes(userId, token, item.SeriesId);
  return {
    id: `jf-${item.SeriesId}`,
    ...seriesWatchState(episodes),
    episodes: episodes.map((ep) => ({
      jellyfinEpisodeId: ep.Id,
      watched: Boolean(ep.UserData?.Played),
      progressPct: progressPercent(ep),
    })),
  };
}
