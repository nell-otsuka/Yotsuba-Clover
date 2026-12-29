import type { HistoryMark } from '../store/anilistHistoryStore.js';
import type { SavedAniListMatch } from '../types.js';
import { type PlaceCards, toCardParts } from './anilistCards.js';
import {
  AniListIndex,
  isSeen,
  LibraryEpisode,
  LibraryTitle,
  matchTitle,
  partOf,
  TitleMatch,
} from './anilistLibraryMatch.js';
import type { JellyfinClient, JellyfinItemDto } from './jellyfinClient.js';
import { episodeKey, KnownEpisode, listMissing } from './missingEpisodes.js';

const MARKS_AT_ONCE = 6;

export interface HistoryUser {
  userId: string;
  jellyfinToken: string;
}

export interface MatchedTitle {
  title: LibraryTitle;
  /** The movie or episodes as Jellyfin sent them, by id. */
  items: Map<string, JellyfinItemDto>;
  /** For the installed seasons. */
  match: TitleMatch;
  /** When the episodes that are not installed were seen, by `season:number`. */
  seenElsewhere: Map<string, string>;
}

/** What the app needs to let the user choose the entry. */
export interface UnsureSeason {
  key: string;
  legacyKey?: string;
  title: string;
  originalTitle?: string;
  year?: number;
  isMovie: boolean;
  season: number;
  episode: number;
  firstEpisode: number;
}

/** What a loaded library looks like next to the user's list. */
export interface FilledHistory {
  /** Titles the user has paused or dropped, and not played since. */
  shelved: Set<string>;
  titles: MatchedTitle[];
}

function toEpisode(item: JellyfinItemDto): LibraryEpisode {
  const number = item.IndexNumber ?? 0;
  return {
    itemId: item.Id,
    season: item.ParentIndexNumber ?? 1,
    number,
    lastNumber: Math.max(number, item.IndexNumberEnd ?? number),
    airDate: item.PremiereDate?.slice(0, 10),
  };
}

export function toTitle(
  item: JellyfinItemDto,
  episodes: JellyfinItemDto[],
  withSpecials = false
): LibraryTitle {
  const isMovie = item.Type === 'Movie';
  const tmdbId = Number(item.ProviderIds?.Tmdb || 0);
  const id = `jf-${item.Id}`;
  const airDate = item.PremiereDate?.slice(0, 10);
  return {
    id,
    key: tmdbId > 0 ? `tmdb-${isMovie ? 'movie' : 'tv'}-${tmdbId}` : id,
    name: item.Name,
    originalTitle: item.OriginalTitle,
    year: item.ProductionYear,
    airDate,
    isMovie,
    episodes: isMovie
      ? [{ itemId: item.Id, season: 1, number: 1, lastNumber: 1, airDate }]
      : episodes
          .filter(
            (ep) =>
              ep.LocationType !== 'Virtual' &&
              ep.IndexNumber &&
              (withSpecials || ep.ParentIndexNumber !== 0)
          )
          .map(toEpisode)
          .sort((a, b) => a.season - b.season || a.number - b.number),
  };
}

const toKnownEpisode = ({ season, number, airDate }: KnownEpisode): LibraryEpisode => ({
  itemId: '',
  season,
  number,
  lastNumber: number,
  airDate,
});

/** When each of these episodes was seen, by `season:number`. Leaves out what was not seen. */
export function listSeenAt(match: TitleMatch, episodes: LibraryEpisode[]): Map<string, string> {
  return new Map(
    episodes.flatMap((episode) => {
      const part = partOf(match.parts, episode);
      if (!part?.entry || !isSeen(part, episode)) return [];
      return [[episodeKey(episode.season, episode.number), part.entry.seenAt] as const];
    })
  );
}

/** Jellyfin keeps more digits, so dates are compared by the second. */
export function isSameTime(a: string | undefined, b: string): boolean {
  return Boolean(a) && Math.abs(Date.parse(a!) - Date.parse(b)) < 1000;
}

function markPlayed(item: JellyfinItemDto, at: string) {
  item.UserData = {
    ...item.UserData,
    Played: true,
    PlaybackPositionTicks: 0,
    LastPlayedDate: at,
  };
}

function markUnplayed(item: JellyfinItemDto) {
  item.UserData = { ...item.UserData, Played: false, PlaybackPositionTicks: 0 };
  delete item.UserData.LastPlayedDate;
}

export interface MatchTitleContext {
  list: AniListIndex;
  saved: Record<string, SavedAniListMatch>;
  getKnownEpisodes?: (tmdbId: number) => KnownEpisode[] | undefined;
  getListedIds?: (key: string) => number[];
  placeCards?: PlaceCards;
}

export function matchLibraryTitle(
  item: JellyfinItemDto,
  episodes: JellyfinItemDto[],
  ctx: MatchTitleContext
): MatchedTitle {
  const items = new Map(episodes.map((ep) => [ep.Id, ep]));
  const whole = toTitle(item, episodes, true);
  const places = ctx.placeCards?.(item, whole.episodes);
  if (places) {
    const parts = toCardParts(places, ctx.list, ctx.saved);
    return { title: whole, items, match: { parts, unsure: [], found: {} }, seenElsewhere: new Map() };
  }
  const title = toTitle(item, episodes);
  const tmdbId = Number(item.ProviderIds?.Tmdb || 0);
  const known = title.isMovie ? undefined : ctx.getKnownEpisodes?.(tmdbId);
  const compared = listMissing(known, episodes);
  const missing = (compared ?? []).map(toKnownEpisode);
  const all = [...title.episodes, ...missing];
  all.sort((a, b) => a.season - b.season || a.number - b.number);
  const listedIds = ctx.getListedIds?.(`${title.isMovie ? 'movie' : 'tv'}:${tmdbId}`);
  const match = matchTitle(
    { ...title, listedIds, isWhole: Boolean(compared), episodes: all },
    ctx.list,
    ctx.saved
  );
  const seasons = new Set(title.episodes.map((ep) => ep.season));
  return {
    title,
    items,
    match: {
      parts: match.parts.filter((part) => seasons.has(part.season)),
      unsure: match.unsure.filter((season) => seasons.has(season)),
      // Only what is installed is kept, and listed in Settings
      found: Object.fromEntries(
        Object.entries(match.found).filter(([, found]) => seasons.has(found.season))
      ),
    },
    seenElsewhere: listSeenAt(match, missing),
  };
}

/** What has to be marked now, by Jellyfin item id. */
function findUnmarkedEntries(
  marks: Record<string, HistoryMark>,
  titles: MatchedTitle[]
) {
  const now = Date.now();
  return titles.flatMap(({ title, items, match }) =>
    title.episodes.flatMap((episode) => {
      const item = items.get(episode.itemId);
      const part = partOf(match.parts, episode);
      if (!item || !part?.entry || item.UserData?.Played || marks[episode.itemId]) return [];
      if (!isSeen(part, episode)) return [];
      // An episode that was started here later keeps that date, and with it its place in the app
      const playedHere = Date.parse(item.UserData?.LastPlayedDate || '') || 0;
      const at = new Date(
        Math.min(now, Math.max(playedHere, Date.parse(part.entry.seenAt)))
      ).toISOString();
      return [{ item, titleId: title.id, mark: { mediaId: part.entry.id, at } }];
    })
  );
}

/** Marks that came from an entry the user has replaced since. */
function findOutdatedEntries(
  marks: Record<string, HistoryMark>,
  titles: MatchedTitle[]
) {
  return titles.flatMap(({ title, items, match }) =>
    title.episodes.flatMap((episode) => {
      const mark = marks[episode.itemId];
      const item = items.get(episode.itemId);
      const part = partOf(match.parts, episode);
      if (!mark || !item || !part || part.mediaId === mark.mediaId) return [];
      return [{ item, mark, isStillSeen: isSeen(part, episode), mediaId: part.mediaId }];
    })
  );
}

export interface SaveMarksOptions<T extends { item: JellyfinItemDto }> {
  jellyfin: JellyfinClient;
  user: HistoryUser;
  saving: Set<string>;
  changes: T[];
  playedAt: (change: T) => string | null;
  onSaved: (saved: T[]) => void;
}

/** Saves in Jellyfin, a few at a time. What fails is tried again with the next library load. */
export async function saveMarksInBatches<T extends { item: JellyfinItemDto }>(
  opts: SaveMarksOptions<T>
): Promise<void> {
  const { jellyfin, user, saving, changes, playedAt, onSaved } = opts;
  const keyOf = ({ item }: T) => `${user.userId}:${item.Id}`;
  const queue = changes.filter((change) => !saving.has(keyOf(change)));
  queue.forEach((change) => saving.add(keyOf(change)));
  const saved: T[] = [];
  let failure: unknown;
  const work = async () => {
    for (let change = queue.shift(); change; change = queue.shift()) {
      try {
        await jellyfin.setPlayed(user.userId, user.jellyfinToken, change.item.Id, playedAt(change));
        saved.push(change);
      } catch (err) {
        failure = err;
      } finally {
        saving.delete(keyOf(change));
      }
    }
  };
  await Promise.all(Array.from({ length: MARKS_AT_ONCE }, work));
  if (saved.length > 0) onSaved(saved);
  if (failure) console.warn('[anilist] could not save every mark in Jellyfin:', failure);
}

function describeSeason(title: LibraryTitle, season: number): UnsureSeason {
  const first = title.episodes.find((ep) => ep.season === season);
  const seasonYear = Number(first?.airDate?.slice(0, 4)) || undefined;
  return {
    key: `${title.key}:${season}`,
    ...(title.key === title.id ? {} : { legacyKey: `${title.id}:${season}` }),
    title: title.name,
    originalTitle: title.originalTitle,
    year: season === 1 ? (title.year ?? seasonYear) : seasonYear,
    isMovie: title.isMovie,
    season,
    episode: first?.number ?? 1,
    firstEpisode: first?.number ?? 1,
  };
}

/** Paused or dropped on AniList, and not played here since. */
function isShelved({ title, items, match }: MatchedTitle): boolean {
  const started = match.parts.filter(({ entry }) => entry && entry.status !== 'PLANNING');
  const shelvedAt = started.at(-1)?.entry?.shelvedAt;
  if (!shelvedAt) return false;
  return title.episodes.every(
    ({ itemId }) =>
      (Date.parse(items.get(itemId)?.UserData?.LastPlayedDate || '') || 0) <= Date.parse(shelvedAt)
  );
}

export function listShelved(titles: MatchedTitle[]): Set<string> {
  return new Set(titles.filter(isShelved).map(({ title }) => title.id));
}

export interface HistoryApplyContext {
  jellyfin: JellyfinClient;
  saving: Set<string>;
  /** As they are now, since a correction changes them on the way. */
  getMarks: () => Record<string, HistoryMark>;
  updateMarks: (change: (marks: Record<string, HistoryMark>) => void) => void;
}

export function applyHistoryChanges(
  user: HistoryUser,
  titles: MatchedTitle[],
  ctx: HistoryApplyContext
): Promise<void> {
  const outdated = findOutdatedEntries(ctx.getMarks(), titles);
  const removed = outdated.filter(
    ({ item, mark, isStillSeen }) =>
      !isStillSeen && isSameTime(item.UserData?.LastPlayedDate, mark.at)
  );
  const isRemoved = new Set(removed.map(({ item }) => item.Id));
  const kept = outdated.filter(({ item }) => !isRemoved.has(item.Id));
  if (kept.length > 0) {
    ctx.updateMarks((next) => {
      for (const { item, mark, isStillSeen, mediaId } of kept) {
        if (isStillSeen && mediaId !== null) next[item.Id] = { ...mark, mediaId };
        else delete next[item.Id];
      }
    });
  }
  const added = findUnmarkedEntries(ctx.getMarks(), titles);
  removed.forEach(({ item }) => markUnplayed(item));
  added.forEach(({ item, mark }) => markPlayed(item, mark.at));
  return Promise.all([
    saveMarksInBatches({
      jellyfin: ctx.jellyfin,
      user,
      saving: ctx.saving,
      changes: removed,
      playedAt: () => null,
      onSaved: (saved) => ctx.updateMarks((next) => saved.forEach(({ item }) => delete next[item.Id])),
    }),
    saveMarksInBatches({
      jellyfin: ctx.jellyfin,
      user,
      saving: ctx.saving,
      changes: added,
      playedAt: ({ mark }) => mark.at,
      onSaved: (saved) =>
        ctx.updateMarks((next) => saved.forEach(({ item, mark }) => (next[item.Id] = mark))),
    }),
  ]).then(() => undefined);
}

export function buildHistoryOverview(
  isOn: boolean,
  marks: Record<string, HistoryMark>,
  titles: MatchedTitle[]
) {
  const waiting = findUnmarkedEntries(marks, titles);
  return {
    isOn,
    marked: Object.values(marks).filter((m) => !m.isUnseen).length,
    waiting: {
      episodes: waiting.length,
      titles: new Set(waiting.map(({ titleId }) => titleId)).size,
    },
    unsure: titles.flatMap(({ title, items, match }) =>
      match.unsure
        .filter((season) =>
          title.episodes.some(
            (ep) => ep.season === season && !items.get(ep.itemId)?.UserData?.Played
          )
        )
        .map((season) => describeSeason(title, season))
    ),
  };
}
