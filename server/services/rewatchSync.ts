import type { Rewatch, RewatchStore } from '../store/rewatchStore.js';
import type { UserProfileStore } from '../store/userProfileStore.js';
import type { AniListClient, AniListScrobbleResult } from './anilistClient.js';
import type { AniListHistory } from './anilistHistory.js';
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

interface PlacedNumber {
  season: number;
  number: number;
}

export interface PlayedEpisode extends PlacedNumber {
  item: JellyfinItemDto;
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

/** Whether an episode is watched again. */
export function covers({ only, seasons }: Rewatch, { season, number }: PlacedNumber): boolean {
  return only ? only[keyOf(season, number)] !== undefined : seasons.includes(season);
}

/** Everything that is watched again of a movie or series: some seasons, or some of its cards. */
export function listRewatchesOf(running: Record<string, Rewatch>, itemId: string): [string, Rewatch][] {
  return Object.entries(running).filter(([, rewatch]) => rewatch.itemId === itemId);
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
      covers(rewatch, { season, number }) &&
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

function describeRewatches(found: [string, Rewatch][]): RewatchView {
  const cards = found.filter(([, { only }]) => only);
  const latest = found.map(([, { sortedAt }]) => sortedAt).sort().at(-1)!;
  return {
    seasons: [...new Set(found.flatMap(([, { seasons }]) => seasons))].sort((a, b) => a - b),
    sortedAt: latest,
    ...(cards.length > 0
      ? { cards: Object.fromEntries(cards.map(([key, { sortedAt }]) => [key.replace('al-', ''), sortedAt])) }
      : {}),
  };
}

export function viewRewatchItems(
  found: [string, Rewatch][],
  items: JellyfinItemDto[]
): { items: JellyfinItemDto[]; rewatch: RewatchView } {
  return {
    items: items.map((item) => {
      const rewatch = found.find(([, own]) => covers(own, placeOf(item)))?.[1];
      if (!rewatch) return item;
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
    rewatch: describeRewatches(found),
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

const orderOf = ({ only }: Rewatch, { season, number }: PlacedNumber) =>
  only?.[keyOf(season, number)] ?? season * 100_000 + number;

export function isLastEpisodeDone(rewatch: Rewatch, items: JellyfinItemDto[]): boolean {
  const last = items
    .filter((item) => item.LocationType !== 'Virtual')
    .map(placeOf)
    .filter((place) => place.number > 0 && covers(rewatch, place))
    .sort((a, b) => orderOf(rewatch, a) - orderOf(rewatch, b))
    .at(-1);
  return !last || Boolean(rewatch.episodes[keyOf(last.season, last.number)]?.isDone);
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
    Boolean(entry.isMovie || store.get(userId).running[entry.title]?.isMovie) ||
    /-movie-/.test(entry.title);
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
