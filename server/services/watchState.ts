import type { Rewatches } from './rewatches.js';
import type { JellyfinClient, JellyfinItemDto, WatchThresholds } from './jellyfinClient.js';
import type { MissingEpisode, MissingEpisodes } from './missingEpisodes.js';
import { TICKS_PER_MINUTE, TICKS_PER_SEC } from '../utils/ticks.js';

/** Where a movie or series resumes. Includes lastPlayedAt even after completion. */
export interface WatchState {
  /** Whether the movie was watched, or everything that is installed of the series. */
  watched?: boolean;
  resumeMinutes?: number;
  /** Length of what is resumed: the movie or that one episode. */
  resumeRuntimeMin?: number;
  resumeSeason?: number;
  resumeEpisode?: number;
  /** When the title or resume point was last played (ISO time), for ordering and history. */
  lastPlayedAt?: string;
  /** Where a season goes on after everything that is installed, when that episode is out. */
  nextMissing?: { season: number; episode: number };
  /** Set while the title is watched again. */
  rewatch?: { seasons: number[] };
}

/** A running rewatch, whose episodes are already shown as they are in it. */
export interface RewatchView {
  seasons: number[];
  /** Where it stands in Continue Watching before anything was played. */
  sortedAt: string;
  /** The same for each card that is watched again. Missing when whole seasons are. */
  cards?: Record<number, string>;
}

function positionTicks(item: JellyfinItemDto): number {
  return item.UserData?.PlaybackPositionTicks || 0;
}

/**
 * A movie or episode is in progress when Jellyfin holds a resumable position for it and it was not
 * watched yet. When thresholds are provided, positions outside Jellyfin's min/max resume thresholds
 * or below the minimum duration are not considered in progress.
 */
export function isInProgress(item: JellyfinItemDto, thresholds?: WatchThresholds): boolean {
  const pos = positionTicks(item);
  if (pos <= 0 || item.UserData?.Played) return false;
  if (!thresholds) return true;
  const runtime = item.RunTimeTicks || 0;
  if (runtime <= 0) return true;
  const durationSec = runtime / TICKS_PER_SEC;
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

/** The in-progress item played most recently, or undefined. */
function latestInProgress(
  items: JellyfinItemDto[],
  thresholds?: WatchThresholds
): JellyfinItemDto | undefined {
  let latest: JellyfinItemDto | undefined;
  for (const item of items) {
    if (!isInProgress(item, thresholds)) continue;
    if (!latest || lastPlayedTime(item) > lastPlayedTime(latest)) latest = item;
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
    return {
      ...(!isEpisode && item.UserData?.Played ? { watched: true } : {}),
      ...(lastPlayedAt ? { lastPlayedAt } : {}),
    };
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

function orderEpisodes(episodes: JellyfinItemDto[]): JellyfinItemDto[] {
  return episodes
    .filter(isRegularEpisode)
    .sort(
      (a, b) =>
        (a.ParentIndexNumber ?? 1) - (b.ParentIndexNumber ?? 1) || a.IndexNumber! - b.IndexNumber!
    );
}

function follows(next: JellyfinItemDto, previous: JellyfinItemDto): boolean {
  const seasons = (next.ParentIndexNumber ?? 1) - (previous.ParentIndexNumber ?? 1);
  const isNextNumber = next.IndexNumber! <= (previous.IndexNumberEnd ?? previous.IndexNumber!) + 1;
  // Some series keep counting through their seasons
  return seasons === 0 ? isNextNumber : seasons === 1 && (next.IndexNumber! <= 1 || isNextNumber);
}

/** An episode without a file, in the form the installed ones have. */
function toItem({ season, number, airDate, seenAt }: MissingEpisode): JellyfinItemDto {
  return {
    Id: '',
    Name: '',
    Type: 'Episode',
    ParentIndexNumber: season,
    IndexNumber: number,
    PremiereDate: airDate,
    UserData: { Played: Boolean(seenAt), LastPlayedDate: seenAt },
  };
}

/** The first unwatched episode after the one finished last, unless something is missing between. */
function findNextUp(
  episodes: JellyfinItemDto[]
): { finished: JellyfinItemDto; next: JellyfinItemDto } | undefined {
  const ordered = orderEpisodes(episodes);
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

/** The day it is here, like the app counts it. Air dates are days without a time. */
function localToday(now = new Date()): string {
  const month = String(now.getMonth() + 1).padStart(2, '0');
  return `${now.getFullYear()}-${month}-${String(now.getDate()).padStart(2, '0')}`;
}

/** The next episode of a season that was started, when it is out but not installed. */
function findNextMissing(
  episodes: JellyfinItemDto[],
  missing: MissingEpisode[]
): WatchState['nextMissing'] {
  const all = [...episodes, ...missing.map(toItem)];
  const next = findNextUp(all)?.next;
  if (!next || next.Id) return undefined;
  const { ParentIndexNumber: season, IndexNumber: episode, PremiereDate: airDate } = next;
  const isOut = Boolean(airDate) && airDate!.slice(0, 10) <= localToday();
  const isStarted = all.some((ep) => ep.UserData?.Played && ep.ParentIndexNumber === season);
  if (!isOut || !isStarted) return undefined;
  return { season: season!, episode: episode! };
}

/**
 * Where a series goes on: at the episode in progress, or at the one after the last finished episode
 * when that was more recent. Without `resumeMinutes`, the episode starts from the beginning.
 */
export function seriesWatchState(
  episodes: JellyfinItemDto[],
  thresholds?: WatchThresholds,
  seriesItem?: JellyfinItemDto,
  missing: MissingEpisode[] = []
): WatchState {
  const resumeEp = latestInProgress(episodes, thresholds);
  // What was seen elsewhere is no gap
  const nextUp = findNextUp([...episodes, ...missing.filter((ep) => ep.seenAt).map(toItem)]);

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

/** Whether everything installed was seen. Specials do not count. */
function isAllSeen(episodes: JellyfinItemDto[]): boolean {
  const installed = episodes.filter(isRegularEpisode);
  return installed.length > 0 && installed.every((ep) => ep.UserData?.Played);
}

/** Where a rewatch goes on: like a series, but there is always a next episode. */
function rewatchState(
  episodes: JellyfinItemDto[],
  sortedAt: string,
  thresholds?: WatchThresholds
): WatchState {
  const state = seriesWatchState(episodes, thresholds);
  if (state.resumeEpisode !== undefined) return state;
  const ordered = orderEpisodes(episodes);
  const last = ordered.map((ep) => Boolean(ep.UserData?.Played)).lastIndexOf(true);
  const next = ordered.slice(last + 1).find((ep) => !ep.UserData?.Played);
  return {
    ...(next ? { resumeSeason: next.ParentIndexNumber ?? 1, resumeEpisode: next.IndexNumber } : {}),
    lastPlayedAt: state.lastPlayedAt ?? sortedAt,
  };
}

/** The state of a title. The seasons watched again and the others go on side by side. */
export function titleWatchState(
  item: JellyfinItemDto,
  episodes: JellyfinItemDto[],
  thresholds?: WatchThresholds,
  view?: RewatchView,
  missing: MissingEpisode[] = []
): WatchState {
  const rewatch = view && { seasons: view.seasons };
  if (item.Type !== 'Series') return { ...watchStateOf(item, false, thresholds), rewatch };
  const watched = isAllSeen(episodes) || undefined;
  if (!view) {
    const state = seriesWatchState(episodes, thresholds, item, missing);
    // An episode that was started goes on, whatever is missing
    const nextMissing = state.resumeMinutes ? undefined : findNextMissing(episodes, missing);
    // A later season is no reason to skip the rest of this one
    return nextMissing
      ? { lastPlayedAt: state.lastPlayedAt, watched, nextMissing }
      : { ...state, watched };
  }
  const isAgain = (ep: JellyfinItemDto) => view.seasons.includes(ep.ParentIndexNumber ?? 1);
  const again = rewatchState(episodes.filter(isAgain), view.sortedAt, thresholds);
  const others = seriesWatchState(
    episodes.filter((ep) => !isAgain(ep)),
    thresholds,
    undefined,
    missing.filter((ep) => !view.seasons.includes(ep.season))
  );
  const isOtherNewer =
    others.resumeEpisode !== undefined &&
    Date.parse(others.lastPlayedAt || '') > Date.parse(again.lastPlayedAt || '');
  return { ...(isOtherNewer ? others : again), watched, rewatch };
}

export interface SavedWatchState extends WatchState {
  /** Library id of the movie or series (`jf-<id>`). */
  id: string;
  /** Watched state of every episode, for a series. */
  episodes?: { jellyfinEpisodeId: string; watched: boolean; progressPct?: number }[];
  /** The same for every card of a series that is shown as several. */
  cards?: ({ id: string } & WatchState)[];
}

type WatchStateReader = Pick<JellyfinClient, 'getItem' | 'getSeriesEpisodes'>;

export interface ReadWatchStateOptions {
  thresholds?: WatchThresholds;
  rewatches?: Pick<Rewatches, 'view'>;
  missing?: Pick<MissingEpisodes, 'list'>;
  /** The cards a series is shown as, or null when it is one. */
  readCards?: (input: CardsInput) => { id: string; state: WatchState }[] | null;
}

interface CardsInput {
  series: JellyfinItemDto;
  files: JellyfinItemDto[];
  thresholds?: WatchThresholds;
  rewatch?: RewatchView;
}

/** Reads back what Jellyfin saved for the movie or series that `itemId` belongs to. */
export async function readSavedWatchState(
  jellyfin: WatchStateReader,
  userId: string,
  token: string,
  itemId: string,
  options: ReadWatchStateOptions = {}
): Promise<SavedWatchState> {
  const { thresholds, rewatches, missing } = options;
  const item = await jellyfin.getItem(userId, token, itemId);
  const show = (titleId: string, items: JellyfinItemDto[]) =>
    rewatches?.view(userId, titleId, items) ?? { items, rewatch: undefined };
  const seriesId = item.Type === 'Series' ? item.Id : item.SeriesId;
  if (!seriesId) {
    const { items, rewatch } = show(item.Id, [item]);
    return { id: `jf-${item.Id}`, ...titleWatchState(items[0], [], thresholds, rewatch) };
  }

  const [saved, series] = await Promise.all([
    jellyfin.getSeriesEpisodes(userId, token, seriesId),
    item.Type === 'Series' || !(missing || options.readCards) ? item : jellyfin.getItem(userId, token, seriesId),
  ]);
  const { items: episodes, rewatch } = show(seriesId, saved);
  const cards = options.readCards?.({ series, files: episodes, thresholds, rewatch });
  return {
    id: `jf-${seriesId}`,
    ...titleWatchState(
      { Id: seriesId, Name: '', Type: 'Series' },
      episodes,
      thresholds,
      rewatch,
      missing?.list(userId, series, saved)
    ),
    ...(cards ? { cards: cards.map(({ id, state }) => ({ id, ...state })) } : {}),
    episodes: episodes.map((ep) => ({
      jellyfinEpisodeId: ep.Id,
      watched: Boolean(ep.UserData?.Played),
      progressPct: progressPercent(ep, thresholds),
    })),
  };
}
