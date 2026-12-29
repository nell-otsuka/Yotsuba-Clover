import { matchOfCard, type PlaceCards } from './anilistCards.js';
import type { AniListHistoryStore, HistoryMark } from '../store/anilistHistoryStore.js';
import type { UserProfileStore } from '../store/userProfileStore.js';
import type { AniListClient, AniListScrobbleResult } from './anilistClient.js';
import {
  applyHistoryChanges,
  buildHistoryOverview,
  FilledHistory,
  HistoryUser,
  isSameTime,
  listSeenAt,
  listShelved,
  MatchedTitle,
  matchLibraryTitle,
  saveMarksInBatches,
  toTitle,
  UnsureSeason,
} from './anilistHistorySync.js';
import { AniListIndex, LibraryTitle, ListEntry, matchTitle, partOf } from './anilistLibraryMatch.js';
import type { AniListStatus } from './anilistProgress.js';
import type { JellyfinClient, JellyfinItemDto } from './jellyfinClient.js';
import { loadLibraries, LoadedLibrary } from './libraryLoader.js';
import type { LibraryUse } from './mediaLibraries.js';
import type { KnownEpisode } from './missingEpisodes.js';

export type { FilledHistory, MatchedTitle };
export { toTitle };

/** The list is read again when it is older than this. */
const LIST_MAX_AGE_MS = 5 * 60_000;
/** After a failure, AniList gets this much time to recover. */
const LIST_RETRY_MS = 60_000;
/** The library does not wait longer than this for AniList. */
const LIST_WAIT_MS = 2_500;
const SHELVED = new Set(['PAUSED', 'DROPPED']);

export interface HistoryOverview {
  isOn: boolean;
  /** Everything marked so far. */
  marked: number;
  /** What turning it on would mark right now. */
  waiting: { episodes: number; titles: number };
  /** Titles that are probably on the list, where only the user can tell. */
  unsure: UnsureSeason[];
}

/**
 * Marks what a user has already seen according to AniList. Every item is marked once: whoever
 * unmarks it afterwards keeps it that way. Nothing is ever sent back to AniList from here.
 */
export class AniListHistory {
  private readonly reading = new Map<string, Promise<void>>();
  private readonly retryAt = new Map<string, number>();
  private readonly writes = new Map<string, number>();
  private readonly saving = new Set<string>();
  private readonly seenElsewhere = new Map<string, Map<string, Map<string, string>>>();

  constructor(
    private readonly deps: {
      anilist: Pick<AniListClient, 'getList'>;
      jellyfin: JellyfinClient;
      profiles: UserProfileStore;
      store: AniListHistoryStore;
      getLibraryUses?: () => Record<string, LibraryUse>;
      getKnownEpisodes?: (tmdbId: number) => KnownEpisode[] | undefined;
      getListedIds?: (key: string) => number[];
      placeCards?: PlaceCards;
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

  /**
   * What the user's list has for the card of an entry, as it was read last. What was seen there
   * only counts here when the user wants that.
   */
  createEntryFinder(userId: string): (entryId: number) => ListEntry | undefined {
    const { profiles, store } = this.deps;
    if (!profiles.getPrefs(userId).anilistToken) return () => undefined;
    const isOn = this.isOn(userId);
    const matches = profiles.getAniListMatches(userId);
    const byId = new Map(store.get(userId).entries.map((entry) => [entry.id, entry]));
    return (entryId) => {
      const entry = byId.get(matchOfCard(matches, entryId).mediaId ?? 0);
      return entry && !isOn ? { ...entry, progress: 0 } : entry;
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
      ...(isListed || listed ? {} : { fetchedAt: undefined }),
    });
  }

  /** Keeps the copy right after a title was taken off the list. */
  noteRemoved(userId: string, mediaId: number) {
    this.writes.set(userId, (this.writes.get(userId) ?? 0) + 1);
    const { entries } = this.deps.store.get(userId);
    this.deps.store.update(userId, { entries: entries.filter(({ id }) => id !== mediaId) });
  }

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
      if (this.writes.get(userId) !== writes) return;
      if (profiles.getPrefs(userId).anilistToken !== anilistToken) return;
      const now = new Date().toISOString();
      const before = new Map((isMine ? copy.entries : []).map((entry) => [entry.id, entry]));
      for (const entry of entries) {
        if (!SHELVED.has(entry.status)) continue;
        const known = before.get(entry.id);
        entry.shelvedAt = known ? (known.shelvedAt ?? now) : entry.seenAt;
      }
      store.update(userId, { username: anilistUsername, fetchedAt: now, entries });
    })().finally(() => this.reading.delete(userId));
    this.reading.set(userId, read);
    return read;
  }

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

  /** The cards a title is shown as, as far as they are installed. Null when it is only one title. */
  findCards(userId: string, item: JellyfinItemDto, episodes: JellyfinItemDto[]): MatchedTitle | null {
    if (!this.deps.placeCards?.(item, [])) return null;
    return this.createMatcher(userId)(item, episodes);
  }

  private createMatcher(userId: string) {
    const ctx = {
      list: new AniListIndex(this.deps.store.get(userId).entries),
      saved: this.deps.profiles.getAniListMatches(userId),
      getKnownEpisodes: this.deps.getKnownEpisodes,
      getListedIds: this.deps.getListedIds,
      placeCards: this.deps.placeCards,
    };
    return (item: JellyfinItemDto, episodes: JellyfinItemDto[]): MatchedTitle =>
      matchLibraryTitle(item, episodes, ctx);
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

  private updateMarks(userId: string, change: (marks: Record<string, HistoryMark>) => void) {
    const marks = { ...this.deps.store.get(userId).marks };
    change(marks);
    this.deps.store.update(userId, { marks });
  }

  private apply(user: HistoryUser, titles: MatchedTitle[]): Promise<void> {
    const { userId } = user;
    const found = Object.assign({}, ...titles.map(({ match }) => match.found));
    if (Object.keys(found).length > 0) this.deps.profiles.setAniListMatches(userId, found);
    return applyHistoryChanges(user, titles, {
      jellyfin: this.deps.jellyfin,
      saving: this.saving,
      getMarks: () => this.deps.store.get(userId).marks,
      updateMarks: (change) => this.updateMarks(userId, change),
    });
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
  async fill(user: HistoryUser, libraries: LoadedLibrary[]): Promise<FilledHistory> {
    const { userId } = user;
    const none = { shelved: new Set<string>(), titles: [] };
    try {
      if (!this.isOn(userId)) {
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
      console.warn('[anilist] could not mark what was seen:', err);
      return none;
    }
  }

  private loadAnime(user: HistoryUser): Promise<LoadedLibrary[]> {
    return loadLibraries(
      this.deps.jellyfin,
      user,
      this.deps.getLibraryUses?.(),
      (library) => library.use === 'anime'
    );
  }

  /** What is marked and what would be. Changes nothing. */
  async getOverview(user: HistoryUser): Promise<HistoryOverview> {
    const [libraries] = await Promise.all([this.loadAnime(user), this.refresh(user.userId)]);
    const titles = this.matchAll(user.userId, libraries);
    return buildHistoryOverview(
      this.isOn(user.userId),
      this.deps.store.get(user.userId).marks,
      titles
    );
  }

  async turnOn(user: HistoryUser): Promise<void> {
    const [libraries] = await Promise.all([this.loadAnime(user), this.refresh(user.userId)]);
    this.deps.profiles.updatePrefs(user.userId, { anilistHistory: true });
    await this.apply(user, this.matchAll(user.userId, libraries));
  }

  /** Stops marking, and takes back what was marked when the user wants that. */
  async turnOff(user: HistoryUser, takeBack: boolean): Promise<void> {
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
    await saveMarksInBatches({
      jellyfin: this.deps.jellyfin,
      user,
      saving: this.saving,
      changes: items.filter(isUntouched).map((item) => ({ item })),
      playedAt: () => null,
      onSaved: (saved) =>
        this.updateMarks(userId, (next) => saved.forEach(({ item }) => delete next[item.Id])),
    });
  }
}
