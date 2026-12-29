import type { Rewatch, RewatchStore } from '../store/rewatchStore.js';
import type { UserProfileStore } from '../store/userProfileStore.js';
import type { AniListClient, AniListScrobbleResult } from './anilistClient.js';
import type { AniListHistory, MatchedTitle } from './anilistHistory.js';
import { LibraryEpisode, LibraryTitle, MatchedPart, partOf } from './anilistLibraryMatch.js';
import { findSavedPart } from './anilistParts.js';
import type { AniListStatus } from './anilistProgress.js';
import type { JellyfinItemDto } from './jellyfinClient.js';
import type { RewatchView } from './watchState.js';

/** Jellyfin and this server write the same play at slightly different times. */
const SAME_PLAY_MS = 60_000;

export interface RewatchUser {
  userId: string;
  jellyfinToken: string;
}

export interface PlayedEpisode {
  item: JellyfinItemDto;
  season: number;
  number: number;
  lastNumber: number;
}

export const keyOf = (season: number, number: number) => `${season}:${number}`;

export function placeOf(item: JellyfinItemDto): PlayedEpisode {
  if (item.Type === 'Movie') return { item, season: 1, number: 1, lastNumber: 1 };
  const number = item.IndexNumber ?? 0;
  return {
    item,
    season: item.ParentIndexNumber ?? 1,
    number,
    lastNumber: Math.max(number, item.IndexNumberEnd ?? number),
  };
}

const timeOf = (date?: string) => Date.parse(date || '') || 0;

/** The episode in this rewatch. Another Jellyfin app may have played it more recently. */
function newestPlayOf(rewatch: Rewatch, item: JellyfinItemDto) {
  const { season, number } = placeOf(item);
  const own = rewatch.episodes[keyOf(season, number)];
  if (own?.isDone) return own;
  const at = item.UserData?.LastPlayedDate;
  const playedAt = timeOf(at);
  if (!at || playedAt <= Math.max(timeOf(rewatch.startedAt), timeOf(own?.at) + SAME_PLAY_MS)) {
    return own;
  }
  // Only looking into something that was seen also changes its date, but it keeps a position
  const ticks = item.UserData?.PlaybackPositionTicks ?? 0;
  return item.UserData?.Played && ticks === 0 ? { at, isDone: true } : { at, ticks };
}

export function findFinishedEpisodes(
  rewatch: Rewatch,
  episodes: JellyfinItemDto[]
): JellyfinItemDto[] {
  return episodes.filter((ep) => {
    const { season, number } = placeOf(ep);
    return (
      rewatch.seasons.includes(season) &&
      !rewatch.episodes[keyOf(season, number)]?.isDone &&
      newestPlayOf(rewatch, ep)?.isDone
    );
  });
}

export function savePlayProgress(
  store: RewatchStore,
  userId: string,
  key: string,
  place: PlayedEpisode,
  positionTicks: number,
  at: string
): void {
  store.update(userId, (all) => {
    const { episodes } = all.running[key];
    const epKey = keyOf(place.season, place.number);
    const { isUnseen } = episodes[epKey] ?? {};
    episodes[epKey] = { at, ticks: positionTicks, ...(isUnseen ? { isUnseen } : {}) };
  });
}

export function viewRewatchItems(
  rewatch: Rewatch,
  items: JellyfinItemDto[]
): { items: JellyfinItemDto[]; rewatch: RewatchView } {
  return {
    items: items.map((item) => {
      if (!rewatch.seasons.includes(placeOf(item).season)) return item;
      const episode = newestPlayOf(rewatch, item);
      return {
        ...item,
        UserData: {
          ...item.UserData,
          Played: Boolean(episode?.isDone),
          PlaybackPositionTicks: episode?.isDone ? 0 : (episode?.ticks ?? 0),
          LastPlayedDate: episode?.at ?? (rewatch.isMovie ? rewatch.sortedAt : undefined),
        },
      };
    }),
    rewatch: { seasons: rewatch.seasons, sortedAt: rewatch.sortedAt },
  };
}

export function findLostMarks(
  rewatch: Rewatch,
  items: JellyfinItemDto[],
  isFinished: boolean
): { item: JellyfinItemDto; at: string }[] {
  // Playing changes the dates, and another app may have taken a mark away
  return items.map(placeOf).flatMap(({ item, season, number }) => {
    const at = rewatch.before[keyOf(season, number)];
    const isSame = item.UserData?.Played && timeOf(item.UserData.LastPlayedDate) === timeOf(at);
    const isLost = isFinished ? !item.UserData?.Played : !isSame;
    return at && isLost ? [{ item, at }] : [];
  });
}

export function isLastEpisodeDone(rewatch: Rewatch, items: JellyfinItemDto[]): boolean {
  const last = items
    .filter((item) => item.LocationType !== 'Virtual')
    .map(placeOf)
    .filter(({ season, number }) => number > 0 && rewatch.seasons.includes(season))
    .sort((a, b) => a.season - b.season || a.number - b.number)
    .at(-1);
  return !last || Boolean(rewatch.episodes[keyOf(last.season, last.number)]?.isDone);
}

/** The AniList entries of these seasons. */
export function findEntriesOf(
  matches: Parameters<typeof findSavedPart>[0],
  title: LibraryTitle,
  seasons: number[]
): string[] {
  return title.episodes
    .filter((ep) => seasons.includes(ep.season))
    .flatMap(({ season, number }) => {
      const part = findSavedPart(matches, `${title.key}:${season}`, `${title.id}:${season}`, number);
      return part?.match.mediaId ? [String(part.match.mediaId)] : [];
    });
}

export interface BeginRewatchOptions {
  store: RewatchStore;
  userId: string;
  title: LibraryTitle;
  items: JellyfinItemDto[];
  seasons: number[];
  sortedAt: string;
  /** Seasons that are already watched again and go on, with their AniList entries. */
  kept?: number[];
  keptEntries?: string[];
}

export function beginRewatchInStore(opts: BeginRewatchOptions): void {
  const { store, userId, title, items, seasons, sortedAt, kept = [], keptEntries = [] } = opts;
  const before = Object.fromEntries(
    items
      .map(placeOf)
      .filter(({ item, season }) => item.UserData?.Played && seasons.includes(season))
      .map(({ item, season, number }) => [
        keyOf(season, number),
        item.UserData?.LastPlayedDate ?? sortedAt,
      ])
  );
  store.update(userId, (all) => {
    const old = all.running[title.key];
    for (const [id, entry] of Object.entries(all.entries)) {
      if (entry.title !== title.key || keptEntries.includes(id)) continue;
      // What AniList already knows as Rewatching goes on, everything else starts anew
      if (entry.isStarted) all.entries[id] = { title: title.key, progress: 0, isStarted: true };
      else delete all.entries[id];
    }
    all.running[title.key] = {
      itemId: title.id.replace(/^jf-/, ''),
      isMovie: title.isMovie,
      seasons: [...kept, ...seasons].sort((a, b) => a - b),
      startedAt: new Date().toISOString(),
      sortedAt,
      episodes: Object.fromEntries(
        Object.entries(old?.episodes ?? {}).filter(([id]) => kept.includes(parseInt(id, 10)))
      ),
      before: { ...old?.before, ...before },
    };
  });
}

function addSeasonToRewatch(
  store: RewatchStore,
  userId: string,
  key: string,
  season: number,
  items: JellyfinItemDto[]
): void {
  store.update(userId, (all) => {
    const rewatch = all.running[key];
    rewatch.seasons = [...rewatch.seasons, season].sort((a, b) => a - b);
    for (const { item, season: s, number } of items.map(placeOf)) {
      if (s === season && item.UserData?.Played) {
        rewatch.before[keyOf(s, number)] = item.UserData.LastPlayedDate ?? rewatch.startedAt;
      }
    }
  });
}

interface FollowEntryOptions {
  store: RewatchStore;
  userId: string;
  key: string;
  mediaId: number;
  seen: LibraryEpisode[];
  isRewatching: boolean;
  at: string;
}

function applyFollowedEntry(opts: FollowEntryOptions): void {
  const { store, userId, key, mediaId, seen, isRewatching, at } = opts;
  const { running, entries } = store.get(userId);
  const news = seen.filter((ep) => {
    const own = running[key].episodes[keyOf(ep.season, ep.number)];
    return !own?.isDone && !own?.isUnseen;
  });
  const known = entries[mediaId];
  if (news.length === 0 && known && Boolean(known.isStarted) === isRewatching) return;
  store.update(userId, (all) => {
    for (const ep of news) {
      all.running[key].episodes[keyOf(ep.season, ep.number)] = { at, isDone: true };
    }
    all.entries[mediaId] = {
      ...known,
      title: key,
      progress: known?.progress ?? 0,
      isStarted: isRewatching,
      isFinished: !isRewatching,
    };
  });
}

interface FollowPartContext {
  store: RewatchStore;
  user: RewatchUser;
  matchedTitle: MatchedTitle;
  seenByHand: number[];
  endWhenDone: (user: RewatchUser, key: string, items: JellyfinItemDto[]) => void;
}

function followPart(part: MatchedPart, ctx: FollowPartContext): void {
  if (!part.entry) return;
  const { store, user, matchedTitle, seenByHand, endWhenDone } = ctx;
  const { userId } = user;
  const { title, items, match } = matchedTitle;
  const { id, status, progress, seenAt } = part.entry;
  const known = store.get(userId).entries[id];
  if (known?.isWaiting) return;
  const isRewatching = status === 'REPEATING';
  if (!isRewatching && !known?.isStarted && !seenByHand.includes(id)) return;
  if (known?.isOver) {
    if (!isRewatching) store.update(userId, (all) => void delete all.entries[id]);
    return;
  }
  if (status === 'PAUSED' || status === 'DROPPED') return;

  const own = title.episodes.filter((ep) => partOf(match.parts, ep) === part);
  const seen = isRewatching ? own.filter((ep) => ep.lastNumber < part.startsAt + progress) : own;
  const all = [...items.values()];
  const running = store.get(userId).running[title.key];
  if (!running?.seasons.includes(part.season)) {
    if (!isRewatching || seen.length === own.length) return;
    if (running) addSeasonToRewatch(store, userId, title.key, part.season, all);
    else beginRewatchInStore({ store, userId, title, items: all, seasons: [part.season], sortedAt: seenAt });
  }
  applyFollowedEntry({ store, userId, key: title.key, mediaId: id, seen, isRewatching, at: seenAt });
  endWhenDone(user, title.key, all);
}

/** Starts, continues and ends rewatches like the user did on AniList. */
export function followListMatches(
  store: RewatchStore,
  user: RewatchUser,
  matched: MatchedTitle[],
  seenByHand: number[],
  endWhenDone: (user: RewatchUser, key: string, items: JellyfinItemDto[]) => void
): void {
  for (const matchedTitle of matched) {
    const isLater = (part: MatchedPart) =>
      Number(seenByHand.length > 0 && part.entry?.status !== 'REPEATING');
    const ordered = [...matchedTitle.match.parts].sort((a, b) => isLater(a) - isLater(b));
    const ctx: FollowPartContext = { store, user, matchedTitle, seenByHand, endWhenDone };
    for (const part of ordered) followPart(part, ctx);
  }
}

export interface NoteProgressInput {
  store: RewatchStore;
  profiles: UserProfileStore;
  userId: string;
  title: string;
  titleId: string;
  season: number;
  episode: number;
  finished: number;
  isSyncing: boolean;
}

export function noteEntryProgress(input: NoteProgressInput): number | null {
  const { store, profiles, userId, title, titleId, season, episode, finished, isSyncing } = input;
  const matches = profiles.getAniListMatches(userId);
  const part = findSavedPart(matches, `${title}:${season}`, `${titleId}:${season}`, episode);
  const mediaId = part?.match.mediaId;
  if (!part || !mediaId) return null;
  const progress = finished > 0 ? Math.max(0, finished - part.startsAt + 1) : 0;
  store.update(userId, (all) => {
    const old = all.entries[mediaId];
    if (old?.isFinished || old?.isStopped) return;
    all.entries[mediaId] = {
      ...old,
      title,
      progress: Math.max(progress, old?.progress ?? 0),
      isWaiting: isSyncing || old?.isWaiting,
    };
  });
  return mediaId;
}

export function clearChangedEntries(
  store: RewatchStore,
  userId: string,
  mediaIds: number[],
  status: AniListStatus | null
): void {
  const known = mediaIds.filter((id) => store.get(userId).entries[id]);
  if (known.length === 0) return;
  store.update(userId, (all) => {
    for (const id of known) {
      const { isWaiting: _, repeat: __, ...rest } = all.entries[id];
      if (status) all.entries[id] = rest;
      else delete all.entries[id];
    }
  });
}

export interface SaveRewatchEntryDeps {
  store: RewatchStore;
  profiles: UserProfileStore;
  anilist: Pick<AniListClient, 'saveRewatch'>;
  history: Pick<AniListHistory, 'noteSaved'>;
}

export async function saveRewatchEntryNow(
  deps: SaveRewatchEntryDeps,
  userId: string,
  id: string
): Promise<AniListScrobbleResult | null> {
  const { store, profiles, anilist, history } = deps;
  const token = profiles.getPrefs(userId).anilistToken;
  const entry = store.get(userId).entries[id];
  if (!token || !entry?.isWaiting) return null;
  const mediaId = Number(id);
  const isMovie =
    Boolean(store.get(userId).running[entry.title]?.isMovie) || /-movie-/.test(entry.title);
  const result = await anilist.saveRewatch(token, mediaId, { ...entry, isMovie }, (repeat) =>
    store.update(userId, (all) => {
      if (all.entries[id]) all.entries[id].repeat ??= repeat;
    })
  );
  if (profiles.getPrefs(userId).anilistToken !== token) return null;
  history.noteSaved(userId, mediaId, result);
  store.update(userId, (all) => {
    const now = all.entries[id];
    if (!now) return;
    now.isStarted = result.status === 'REPEATING';
    now.isFinished = result.status === 'COMPLETED';
    const isNewer =
      now.progress > entry.progress || Boolean(now.isStopped) !== Boolean(entry.isStopped);
    if (!isNewer) delete now.isWaiting;
    if (now.isOver && !now.isWaiting && !now.isStarted) delete all.entries[id];
  });
  return result;
}
