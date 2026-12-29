import type { Rewatch, RewatchStore } from '../store/rewatchStore.js';
import type { UserProfileStore } from '../store/userProfileStore.js';
import { cardTitleOf } from './anilistCards.js';
import { type AniListHistory, type MatchedTitle, toTitle } from './anilistHistory.js';
import { type LibraryTitle, partOf } from './anilistLibraryMatch.js';
import { findSavedPart } from './anilistParts.js';
import type { JellyfinItemDto } from './jellyfinClient.js';
import { covers, keyOf, placeOf } from './rewatchSync.js';

/** What is watched again. Everything, when nothing is chosen. */
export interface RewatchChoice {
  seasons?: number[];
  /** The card of a series that is shown as several. */
  entryId?: number;
}

/** Null when it makes no sense. */
export function readRewatchChoice(body: unknown): RewatchChoice | null {
  const { seasons, entryId } = (body || {}) as { seasons?: unknown; entryId?: unknown };
  const areSeasons = Array.isArray(seasons) && seasons.length > 0 && seasons.every(Number.isInteger);
  if (seasons !== undefined && !areSeasons) return null;
  if (entryId !== undefined && !(Number.isInteger(entryId) && Number(entryId) > 0)) return null;
  return { seasons: seasons as number[] | undefined, entryId: entryId as number | undefined };
}

/** The AniList entries of these seasons. */
function findEntriesOf(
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

/** The card that is watched again, or nothing for whole seasons. */
export interface RewatchedCard {
  key: string;
  only: Record<string, number>;
}

/** The installed episodes of a card, with their number in its entry. */
export function readRewatchedCard(
  { title, match }: Pick<MatchedTitle, 'title' | 'match'>,
  entryId: number
): RewatchedCard | null {
  const own = title.episodes.flatMap((ep): [string, number][] => {
    const part = partOf(match.parts, ep);
    return part?.card === entryId ? [[keyOf(ep.season, ep.number), ep.number - part.startsAt + 1]] : [];
  });
  return own.length > 0 ? { key: cardTitleOf(entryId), only: Object.fromEntries(own) } : null;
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
  card?: RewatchedCard;
}

export function beginRewatchInStore(opts: BeginRewatchOptions): void {
  const { store, userId, title, items, seasons, sortedAt, kept = [], keptEntries = [], card } = opts;
  const key = card?.key ?? title.key;
  const range = { seasons, only: card?.only } as Rewatch;
  const before = Object.fromEntries(
    items
      .map(placeOf)
      .filter((place) => place.item.UserData?.Played && covers(range, place))
      .map(({ item, season, number }) => [
        keyOf(season, number),
        item.UserData?.LastPlayedDate ?? sortedAt,
      ])
  );
  store.update(userId, (all) => {
    const old = all.running[key];
    for (const [id, entry] of Object.entries(all.entries)) {
      if (entry.title !== key || keptEntries.includes(id)) continue;
      // What AniList already knows as Rewatching goes on, everything else starts anew
      if (entry.isStarted) all.entries[id] = { title: key, progress: 0, isStarted: true };
      else delete all.entries[id];
    }
    all.running[key] = {
      ...(card ? { only: card.only, series: title.key } : {}),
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

export function addSeasonToRewatch(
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

interface BeginDeps {
  store: RewatchStore;
  profiles: UserProfileStore;
  history: Pick<AniListHistory, 'findCards'>;
}

/** Answers with the first episode, or null when nothing of it is installed. */
export function beginRewatch(
  { store, profiles, history }: BeginDeps,
  userId: string,
  item: JellyfinItemDto,
  episodes: JellyfinItemDto[],
  { seasons: wanted, entryId }: RewatchChoice
): { key: string; season: number; number: number } | null {
  const sortedAt = new Date().toISOString();
  if (entryId) {
    const cards = history.findCards(userId, item, episodes);
    const card = cards && readRewatchedCard(cards, entryId);
    if (!cards || !card) return null;
    const seasons = [...new Set(Object.keys(card.only).map((key) => parseInt(key, 10)))];
    beginRewatchInStore({ store, userId, title: cards.title, items: episodes, seasons, sortedAt, card });
    return { key: card.key, season: 1, number: 1 };
  }
  const title = toTitle(item, episodes);
  const installed = [...new Set(title.episodes.map((ep) => ep.season))];
  const seasons = installed.filter((season) => !wanted || wanted.includes(season));
  if (seasons.length === 0) return null;
  // Another season that is already watched again goes on
  const running = store.get(userId).running[title.key]?.seasons ?? [];
  const kept = running.filter((season) => !seasons.includes(season));
  const keptEntries = findEntriesOf(profiles.getAniListMatches(userId), title, kept);
  beginRewatchInStore({ store, userId, title, items: episodes, seasons, sortedAt, kept, keptEntries });
  const first = title.episodes.find((ep) => ep.season === seasons[0])!;
  return { key: title.key, season: first.season, number: first.number };
}
