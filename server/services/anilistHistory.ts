import type { AniListHistoryStore, HistoryMark } from '../store/anilistHistoryStore.js';
import type { UserProfileStore } from '../store/userProfileStore.js';
import type { AniListClient, AniListScrobbleResult } from './anilistClient.js';
import {
  AniListIndex,
  isSeen,
  LibraryEpisode,
  LibraryTitle,
  ListEntry,
  matchTitle,
  partOf,
  TitleMatch,
} from './anilistLibraryMatch.js';
import type { AniListStatus } from './anilistProgress.js';
import type { JellyfinClient, JellyfinItemDto } from './jellyfinClient.js';
import { loadLibraries, LoadedLibrary } from './libraryLoader.js';
import type { LibraryUse } from './mediaLibraries.js';
import { episodeKey, KnownEpisode, listMissing } from './missingEpisodes.js';

/** The list is read again when it is older than this. */
const LIST_MAX_AGE_MS = 5 * 60_000;
/** After a failure, AniList gets this much time to recover. */
const LIST_RETRY_MS = 60_000;
/** The library does not wait longer than this for AniList. */
const LIST_WAIT_MS = 2_500;
const MARKS_AT_ONCE = 6;
const SHELVED = new Set(['PAUSED', 'DROPPED']);

interface User {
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
interface UnsureSeason {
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

export interface HistoryOverview {
  isOn: boolean;
  /** Everything marked so far. */
  marked: number;
  /** What turning it on would mark right now. */
  waiting: { episodes: number; titles: number };
  /** Titles that are probably on the list, where only the user can tell. */
  unsure: UnsureSeason[];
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

export function toTitle(item: JellyfinItemDto, episodes: JellyfinItemDto[]): LibraryTitle {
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
            (ep) => ep.LocationType !== 'Virtual' && ep.IndexNumber && ep.ParentIndexNumber !== 0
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
function listSeenAt(match: TitleMatch, episodes: LibraryEpisode[]): Map<string, string> {
  return new Map(
    episodes.flatMap((episode) => {
      const part = partOf(match.parts, episode);
      if (!part?.entry || !isSeen(part, episode)) return [];
      return [[episodeKey(episode.season, episode.number), part.entry.seenAt] as const];
    })
  );
}

/** Jellyfin keeps more digits, so dates are compared by the second. */
function isSameTime(a: string | undefined, b: string): boolean {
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

/**
 * Marks what a user has already seen according to AniList. Every item is marked once: whoever
 * unmarks it afterwards keeps it that way. Nothing is ever sent back to AniList from here.
 */
export class AniListHistory {
  private readonly reading = new Map<string, Promise<void>>();
  private readonly retryAt = new Map<string, number>();
  /** How often an entry was changed from here, to notice a list that was read before that. */
  private readonly writes = new Map<string, number>();
  /** Items being saved right now, so two open tabs do not save them twice. */
  private readonly saving = new Set<string>();
  /** What each user has seen of the titles in the library without having it installed. */
  private readonly seenElsewhere = new Map<string, Map<string, Map<string, string>>>();

  constructor(
    private readonly deps: {
      anilist: Pick<AniListClient, 'getList'>;
      jellyfin: JellyfinClient;
      profiles: UserProfileStore;
      store: AniListHistoryStore;
      getLibraryUses?: () => Record<string, LibraryUse>;
      /** Every episode of a series, so a season without files is recognized as well. */
      getKnownEpisodes?: (tmdbId: number) => KnownEpisode[] | undefined;
      /** The AniList entries of a title, by `tv:<TMDB id>` or `movie:<TMDB id>`. */
      getListedIds?: (key: string) => number[];
    }
  ) {}

  isOn(userId: string): boolean {
    const prefs = this.deps.profiles.getPrefs(userId);
    return prefs.anilistHistory && prefs.anilistConnected && Boolean(prefs.anilistToken);
  }

  /** For another AniList account, or none. What was marked stays. */
  forgetList(userId: string): void {
    this.deps.store.forgetList(userId);
  }

  /** The user's list, at most a few minutes old. */
  async readList(userId: string): Promise<ListEntry[]> {
    await this.refresh(userId);
    return this.deps.store.get(userId).entries;
  }

  /** The entries with one status. */
  async listIds(userId: string, status: AniListStatus): Promise<number[]> {
    const entries = await this.readList(userId);
    return entries.filter((entry) => entry.status === status).map(({ id }) => id);
  }

  /**
   * Finds every status a title has on the list, by `tv:<TMDB id>` or `movie:<TMDB id>`. There can be
   * several, since a season is an entry of its own.
   */
  async createStatusFinder(
    userId: string
  ): Promise<(key: string) => AniListStatus[] | undefined> {
    const { profiles, store, getListedIds } = this.deps;
    if (!profiles.getPrefs(userId).anilistToken) return () => undefined;
    await this.refreshBriefly(userId);
    const byId = new Map(store.get(userId).entries.map((entry) => [entry.id, entry.status]));
    const chosen = new Map<string, number[]>();
    for (const [part, { mediaId }] of Object.entries(profiles.getAniListMatches(userId))) {
      const [, kind, tmdbId] = /^tmdb-(tv|movie)-(\d+):/.exec(part) ?? [];
      if (kind && mediaId) {
        const key = `${kind}:${tmdbId}`;
        chosen.set(key, [...(chosen.get(key) ?? []), mediaId]);
      }
    }
    return (key) => {
      const ids = [...(chosen.get(key) ?? []), ...(getListedIds?.(key) ?? [])];
      const statuses = new Set(ids.flatMap((id) => byId.get(id) ?? []));
      return statuses.size > 0 ? [...statuses] : undefined;
    };
  }

  /** Keeps the copy right after an episode was saved on AniList. */
  noteSaved(
    userId: string,
    mediaId: number,
    { status, progress, listed }: Pick<AniListScrobbleResult, 'status' | 'progress' | 'listed'>
  ) {
    this.writes.set(userId, (this.writes.get(userId) ?? 0) + 1);
    const { entries, fetchedAt } = this.deps.store.get(userId);
    if (!fetchedAt) return;
    const isListed = entries.some((entry) => entry.id === mediaId);
    const now = new Date().toISOString();
    this.deps.store.update(userId, {
      entries: [...entries, ...(isListed || !listed ? [] : [listed])].map((entry) => {
        if (entry.id !== mediaId) return entry;
        const next = { ...entry, progress, status: status ?? entry.status };
        next.shelvedAt = SHELVED.has(next.status) ? (entry.shelvedAt ?? now) : undefined;
        return next;
      }),
      // Something changed on AniList that the copy does not know
      ...(isListed || listed ? {} : { fetchedAt: undefined }),
    });
  }

  /** Keeps the copy right after a title was taken off the list. */
  noteRemoved(userId: string, mediaId: number) {
    this.writes.set(userId, (this.writes.get(userId) ?? 0) + 1);
    const { entries } = this.deps.store.get(userId);
    this.deps.store.update(userId, { entries: entries.filter(({ id }) => id !== mediaId) });
  }

  /** Reads the list again when the copy is old. Rejects when AniList cannot be read. */
  private refresh(userId: string): Promise<void> {
    const { profiles, store, anilist } = this.deps;
    const { anilistToken, anilistUsername } = profiles.getPrefs(userId);
    const copy = store.get(userId);
    const isMine = copy.username === anilistUsername;
    const age = Date.now() - Date.parse(copy.fetchedAt || '');
    if (!anilistToken || (isMine && age < LIST_MAX_AGE_MS)) return Promise.resolve();

    const running = this.reading.get(userId);
    if (running) return running;
    const read = (async () => {
      const writes = this.writes.get(userId);
      const entries = await anilist.getList(anilistToken);
      // Read again next time, since this can still be from before the change
      if (this.writes.get(userId) !== writes) return;
      // Another account may have been connected in the meantime
      if (profiles.getPrefs(userId).anilistToken !== anilistToken) return;
      const now = new Date().toISOString();
      const before = new Map((isMine ? copy.entries : []).map((entry) => [entry.id, entry]));
      for (const entry of entries) {
        if (!SHELVED.has(entry.status)) continue;
        const known = before.get(entry.id);
        // On a list that is new here, it can have been paused long before it was played here
        entry.shelvedAt = known ? (known.shelvedAt ?? now) : entry.seenAt;
      }
      store.update(userId, { username: anilistUsername, fetchedAt: now, entries });
    })().finally(() => this.reading.delete(userId));
    this.reading.set(userId, read);
    return read;
  }

  /** Goes on with the last copy when AniList is slow or cannot be read. */
  private async refreshBriefly(userId: string): Promise<void> {
    if (Date.now() < (this.retryAt.get(userId) ?? 0)) return;
    const refreshed = this.refresh(userId).catch((err) => {
      this.retryAt.set(userId, Date.now() + LIST_RETRY_MS);
      console.warn('[anilist] could not read the list, using the last copy:', err);
    });
    await Promise.race([refreshed, new Promise((done) => setTimeout(done, LIST_WAIT_MS))]);
  }

  private matchAll(userId: string, libraries: LoadedLibrary[]): MatchedTitle[] {
    const matchOne = this.createMatcher(userId);
    return libraries
      .filter(({ library }) => library.use === 'anime')
      .flatMap(({ items, episodesBySeries }) =>
        items.map((item) =>
          matchOne(item, item.Type === 'Movie' ? [item] : (episodesBySeries.get(item.Id) ?? []))
        )
      );
  }

  private createMatcher(userId: string) {
    const list = new AniListIndex(this.deps.store.get(userId).entries);
    const saved = this.deps.profiles.getAniListMatches(userId);
    return (item: JellyfinItemDto, episodes: JellyfinItemDto[]): MatchedTitle => {
      const title = toTitle(item, episodes);
      const tmdbId = Number(item.ProviderIds?.Tmdb || 0);
      const known = title.isMovie ? undefined : this.deps.getKnownEpisodes?.(tmdbId);
      const compared = listMissing(known, episodes);
      const missing = (compared ?? []).map(toKnownEpisode);
      const all = [...title.episodes, ...missing];
      all.sort((a, b) => a.season - b.season || a.number - b.number);
      const listedIds = this.deps.getListedIds?.(`${title.isMovie ? 'movie' : 'tv'}:${tmdbId}`);
      const match = matchTitle(
        { ...title, listedIds, isWhole: Boolean(compared), episodes: all },
        list,
        saved
      );
      const seasons = new Set(title.episodes.map((ep) => ep.season));
      return {
        title,
        items: new Map(episodes.map((ep) => [ep.Id, ep])),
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
    };
  }

  /** One title next to the user's list as it is now. `episodes` is the movie itself for a movie. */
  async match(
    userId: string,
    item: JellyfinItemDto,
    episodes: JellyfinItemDto[]
  ): Promise<MatchedTitle> {
    await this.refresh(userId);
    return this.createMatcher(userId)(item, episodes);
  }

  /** What was seen of a title in the library that is not installed, by the key of the title. */
  getSeenElsewhere(userId: string, key: string): Map<string, string> | undefined {
    return this.isOn(userId) ? this.seenElsewhere.get(userId)?.get(key) : undefined;
  }

  /** What was seen of a title that may not be in the library, by `season:number`. */
  findSeen(userId: string, title: LibraryTitle): Map<string, string> {
    if (!this.isOn(userId)) return new Map();
    const known = this.getSeenElsewhere(userId, title.key);
    if (known) return known;
    const list = new AniListIndex(this.deps.store.get(userId).entries);
    const match = matchTitle(title, list, this.deps.profiles.getAniListMatches(userId));
    return listSeenAt(match, title.episodes);
  }

  /** What has to be marked now, by Jellyfin item id. */
  private findUnmarked(userId: string, titles: MatchedTitle[]) {
    const { marks } = this.deps.store.get(userId);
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
  private findOutdated(userId: string, titles: MatchedTitle[]) {
    const { marks } = this.deps.store.get(userId);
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

  /** Saves in Jellyfin, a few at a time. What fails is tried again with the next library load. */
  private async saveAll<T extends { item: JellyfinItemDto }>(
    user: User,
    changes: T[],
    playedAt: (change: T) => string | null,
    onSaved: (saved: T[]) => void
  ): Promise<void> {
    const keyOf = ({ item }: T) => `${user.userId}:${item.Id}`;
    const queue = changes.filter((change) => !this.saving.has(keyOf(change)));
    queue.forEach((change) => this.saving.add(keyOf(change)));
    const saved: T[] = [];
    let failure: unknown;
    const work = async () => {
      for (let change = queue.shift(); change; change = queue.shift()) {
        try {
          await this.deps.jellyfin.setPlayed(
            user.userId,
            user.jellyfinToken,
            change.item.Id,
            playedAt(change)
          );
          saved.push(change);
        } catch (err) {
          failure = err;
        } finally {
          this.saving.delete(keyOf(change));
        }
      }
    };
    await Promise.all(Array.from({ length: MARKS_AT_ONCE }, work));
    if (saved.length > 0) onSaved(saved);
    if (failure) console.warn('[anilist] could not save every mark in Jellyfin:', failure);
  }

  private updateMarks(userId: string, change: (marks: Record<string, HistoryMark>) => void) {
    const marks = { ...this.deps.store.get(userId).marks };
    change(marks);
    this.deps.store.update(userId, { marks });
  }

  /** Changes the loaded items right away and returns the saving in Jellyfin. */
  private apply(user: User, titles: MatchedTitle[]): Promise<void> {
    const { userId } = user;
    const found = Object.assign({}, ...titles.map(({ match }) => match.found));
    if (Object.keys(found).length > 0) this.deps.profiles.setAniListMatches(userId, found);

    const outdated = this.findOutdated(userId, titles);
    // Something played here since then stays as it is
    const removed = outdated.filter(
      ({ item, mark, isStillSeen }) =>
        !isStillSeen && isSameTime(item.UserData?.LastPlayedDate, mark.at)
    );
    const isRemoved = new Set(removed.map(({ item }) => item.Id));
    const kept = outdated.filter(({ item }) => !isRemoved.has(item.Id));
    if (kept.length > 0) {
      this.updateMarks(userId, (marks) => {
        for (const { item, mark, isStillSeen, mediaId } of kept) {
          if (isStillSeen && mediaId !== null) marks[item.Id] = { ...mark, mediaId };
          else delete marks[item.Id];
        }
      });
    }
    const added = this.findUnmarked(userId, titles);
    removed.forEach(({ item }) => markUnplayed(item));
    added.forEach(({ item, mark }) => markPlayed(item, mark.at));

    return Promise.all([
      this.saveAll(
        user,
        removed,
        () => null,
        (saved) =>
          this.updateMarks(userId, (marks) => saved.forEach(({ item }) => delete marks[item.Id]))
      ),
      this.saveAll(
        user,
        added,
        ({ mark }) => mark.at,
        (saved) =>
          this.updateMarks(userId, (marks) =>
            saved.forEach(({ item, mark }) => (marks[item.Id] = mark))
          )
      ),
    ]).then(() => undefined);
  }

  /** Remembers what the user marked as not watched, so the list does not mark it again. */
  keepUnseen(
    userId: string,
    item: JellyfinItemDto,
    episodes: JellyfinItemDto[],
    unseen: JellyfinItemDto[]
  ) {
    if (!this.isOn(userId)) return;
    const { title, match } = this.createMatcher(userId)(item, episodes);
    const ids = new Set(unseen.map(({ Id }) => Id));
    const at = new Date().toISOString();
    this.updateMarks(userId, (marks) => {
      for (const episode of title.episodes) {
        const mediaId = ids.has(episode.itemId) && partOf(match.parts, episode)?.mediaId;
        if (mediaId) marks[episode.itemId] = { mediaId, at, isUnseen: true };
      }
    });
  }

  /** Forgets marks of files that are gone, so the same title is marked again when it returns. */
  private forgetMissing(userId: string, libraries: LoadedLibrary[]) {
    if (libraries.some((library) => library.isUnread)) return;
    const { marks } = this.deps.store.get(userId);
    const present = new Set(
      libraries.flatMap(({ items, episodesBySeries }) => [
        ...items.map((item) => item.Id),
        ...[...episodesBySeries.values()].flat().map((episode) => episode.Id),
      ])
    );
    const missing = Object.keys(marks).filter((id) => !present.has(id));
    if (present.size === 0 || missing.length === 0) return;
    this.updateMarks(userId, (next) => missing.forEach((id) => delete next[id]));
  }

  /**
   * Marks what was seen in a library that is about to be shown, so a new download is never shown
   * as unwatched first.
   */
  async fill(user: User, libraries: LoadedLibrary[]): Promise<FilledHistory> {
    const { userId } = user;
    const none = { shelved: new Set<string>(), titles: [] };
    try {
      if (!this.isOn(userId)) {
        // Nothing is marked then, but what was paused or dropped still leaves Continue Watching
        const { entries } = this.deps.store.get(userId);
        if (!entries.some((entry) => entry.shelvedAt)) return none;
        return { ...none, shelved: listShelved(this.matchAll(userId, libraries)) };
      }
      await this.refreshBriefly(userId);
      this.forgetMissing(userId, libraries);
      const titles = this.matchAll(userId, libraries);
      this.seenElsewhere.set(
        userId,
        new Map(titles.map(({ title, seenElsewhere }) => [title.key, seenElsewhere]))
      );
      this.apply(user, titles).catch((err) =>
        console.warn('[anilist] could not save what was seen:', err)
      );
      return { shelved: listShelved(titles), titles };
    } catch (err) {
      // The library is more important than its marks
      console.warn('[anilist] could not mark what was seen:', err);
      return none;
    }
  }

  private loadAnime(user: User): Promise<LoadedLibrary[]> {
    return loadLibraries(
      this.deps.jellyfin,
      user,
      this.deps.getLibraryUses?.(),
      (library) => library.use === 'anime'
    );
  }

  /** What is marked and what would be. Changes nothing. */
  async getOverview(user: User): Promise<HistoryOverview> {
    const [libraries] = await Promise.all([this.loadAnime(user), this.refresh(user.userId)]);
    const titles = this.matchAll(user.userId, libraries);
    const waiting = this.findUnmarked(user.userId, titles);
    return {
      isOn: this.isOn(user.userId),
      marked: Object.values(this.deps.store.get(user.userId).marks).filter((m) => !m.isUnseen)
        .length,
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

  async turnOn(user: User): Promise<void> {
    const [libraries] = await Promise.all([this.loadAnime(user), this.refresh(user.userId)]);
    this.deps.profiles.updatePrefs(user.userId, { anilistHistory: true });
    await this.apply(user, this.matchAll(user.userId, libraries));
  }

  /** Stops marking, and takes back what was marked when the user wants that. */
  async turnOff(user: User, takeBack: boolean): Promise<void> {
    const { userId } = user;
    this.deps.profiles.updatePrefs(userId, { anilistHistory: false });
    if (!takeBack) return;
    const { marks } = this.deps.store.get(userId);
    const items = (await this.loadAnime(user)).flatMap(({ items: titles, episodesBySeries }) => [
      ...titles,
      ...[...episodesBySeries.values()].flat(),
    ]);
    const isUntouched = (item: JellyfinItemDto) =>
      Boolean(marks[item.Id]) && isSameTime(item.UserData?.LastPlayedDate, marks[item.Id].at);
    const kept = new Set(items.filter((item) => !isUntouched(item)).map((item) => item.Id));
    this.updateMarks(userId, (next) => kept.forEach((id) => delete next[id]));
    await this.saveAll(
      user,
      items.filter(isUntouched).map((item) => ({ item })),
      () => null,
      (saved) =>
        this.updateMarks(userId, (next) => saved.forEach(({ item }) => delete next[item.Id]))
    );
  }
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

function listShelved(titles: MatchedTitle[]): Set<string> {
  return new Set(titles.filter(isShelved).map(({ title }) => title.id));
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
