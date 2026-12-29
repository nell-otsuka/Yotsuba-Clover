import type { Rewatch, RewatchEntry, RewatchStore } from '../store/rewatchStore.js';
import type { UserProfileStore } from '../store/userProfileStore.js';
import type { AniListClient, AniListScrobbleResult } from './anilistClient.js';
import { AniListHistory, MatchedTitle, toTitle } from './anilistHistory.js';
import type { AniListStatus } from './anilistProgress.js';
import type { JellyfinClient, JellyfinItemDto, WatchThresholds } from './jellyfinClient.js';
import type { LoadedLibrary } from './libraryLoader.js';
import {
  beginRewatchInStore,
  clearChangedEntries,
  findEntriesOf,
  findFinishedEpisodes,
  findLostMarks,
  followListMatches,
  isLastEpisodeDone,
  keyOf,
  noteEntryProgress,
  placeOf,
  RewatchUser,
  savePlayProgress,
  saveRewatchEntryNow,
  viewRewatchItems,
} from './rewatchSync.js';
import type { RewatchView } from './watchState.js';

const RETRY_MS = 60_000;
const SAVE_WAIT_MS = 2_500;

/**
 * Watching a title again. It only starts when the user starts it, here or with `Rewatching` on
 * AniList. A rewatch has its own progress next to the marks in Jellyfin, which stay as they are.
 */
export class Rewatches {
  /** What each user is playing. Only what never changes with watching is read from it. */
  private readonly playing = new Map<string, JellyfinItemDto>();
  private readonly retryAt = new Map<string, number>();
  private readonly saving = new Map<string, Promise<unknown>>();

  constructor(
    private readonly deps: {
      jellyfin: Pick<JellyfinClient, 'getItem' | 'getSeriesEpisodes' | 'setPlayed'>;
      anilist: Pick<AniListClient, 'saveRewatch'>;
      profiles: UserProfileStore;
      history: Pick<AniListHistory, 'noteSaved' | 'match'>;
      store: RewatchStore;
    }
  ) {}

  private find(userId: string, itemId: string): [string, Rewatch] | undefined {
    const { running } = this.deps.store.get(userId);
    return Object.entries(running).find(([, rewatch]) => rewatch.itemId === itemId);
  }

  /** Whether an episode belongs to a rewatch, by the key of its season (`tmdb-tv-9:2`). */
  isRunning(userId: string, seasonKey: string): boolean {
    const [title, season] = seasonKey.split(':');
    return Boolean(
      this.deps.store.get(userId).running[title]?.seasons.includes(parseInt(season, 10))
    );
  }

  /** Whether AniList still says that the entry was only seen before. */
  isNews(userId: string, seasonKey: string, mediaId: number): boolean {
    const entry = this.deps.store.get(userId).entries[mediaId];
    return this.isRunning(userId, seasonKey) && !entry?.isStarted && !entry?.isFinished;
  }

  private isSyncing(userId: string): boolean {
    const prefs = this.deps.profiles.getPrefs(userId);
    return Boolean(prefs.anilistConnected && prefs.anilistToken && prefs.anilistAutoSync);
  }

  /** The items of a title as they are in its rewatch. */
  view(
    userId: string,
    itemId: string,
    items: JellyfinItemDto[]
  ): { items: JellyfinItemDto[]; rewatch?: RewatchView } {
    const rewatch = this.find(userId, itemId)?.[1];
    return rewatch ? viewRewatchItems(rewatch, items) : { items };
  }

  /**
   * Brings a library that is about to be shown up to date: follows the user's AniList list, and
   * shows the titles in a rewatch as they are in it.
   */
  fill(
    user: RewatchUser,
    libraries: LoadedLibrary[],
    matched: MatchedTitle[]
  ): Map<string, RewatchView> {
    const views = new Map<string, RewatchView>();
    try {
      void this.followList(user, matched);
      for (const { items, episodesBySeries } of libraries) {
        items.forEach((item, index) => {
          const isMovie = item.Type === 'Movie';
          const episodes = isMovie ? [item] : (episodesBySeries.get(item.Id) ?? []);
          this.followFiles(user, item, episodes);
          const { items: shown, rewatch } = this.view(user.userId, item.Id, episodes);
          if (!rewatch) return;
          views.set(item.Id, rewatch);
          if (isMovie) items[index] = shown[0];
          else episodesBySeries.set(item.Id, shown);
        });
      }
    } catch (err) {
      console.warn('[rewatch] could not read what is watched again:', err);
    }
    void this.saveWaiting(user.userId).catch(() => undefined);
    return views;
  }

  private followFiles(user: RewatchUser, item: JellyfinItemDto, episodes: JellyfinItemDto[]): void {
    const { running } = this.deps.store.get(user.userId);
    if (Object.keys(running).length === 0) return;
    const { key } = toTitle(item, episodes);
    const rewatch = running[key];
    if (!rewatch || episodes.length === 0) return;
    if (rewatch.itemId !== item.Id) {
      this.deps.store.update(user.userId, (all) => {
        all.running[key].itemId = item.Id;
      });
    }
    const finished = findFinishedEpisodes(rewatch, episodes);
    for (const ep of finished) this.finishEpisode(user, key, ep, ep.UserData!.LastPlayedDate!);
    void this.endWhenDone(user, key, episodes);
  }

  /** Starts over with the given seasons, or with everything that is installed. */
  async start(user: RewatchUser, itemId: string, wanted?: number[]): Promise<boolean> {
    const { userId, jellyfinToken } = user;
    const { jellyfin, store } = this.deps;
    const item = await jellyfin.getItem(userId, jellyfinToken, itemId);
    const episodes =
      item.Type === 'Movie'
        ? [item]
        : await jellyfin.getSeriesEpisodes(userId, jellyfinToken, itemId);
    const title = toTitle(item, episodes);
    const installed = [...new Set(title.episodes.map((ep) => ep.season))];
    const seasons = installed.filter((season) => !wanted || wanted.includes(season));
    if (seasons.length === 0) return false;

    const now = new Date().toISOString();
    // Another season that is already watched again goes on
    const kept = (store.get(userId).running[title.key]?.seasons ?? []).filter((s) => !seasons.includes(s));
    const keptEntries = findEntriesOf(this.deps.profiles.getAniListMatches(userId), title, kept);
    beginRewatchInStore({ store, userId, title, items: episodes, seasons, sortedAt: now, kept, keptEntries });
    this.forgetPlaying(userId);
    const first = title.episodes.find((ep) => ep.season === seasons[0])!;
    this.note(userId, title.key, title.id, first.season, first.number, 0);
    await this.saveSoon(userId);
    return Boolean(store.get(userId).running[title.key]);
  }

  /** Stops a rewatch, which brings back what was seen before. */
  async stop(user: RewatchUser, itemId: string): Promise<void> {
    const { userId, jellyfinToken } = user;
    const found = this.find(userId, itemId);
    if (!found) return;
    const [key, rewatch] = found;
    const items = rewatch.isMovie
      ? [await this.deps.jellyfin.getItem(userId, jellyfinToken, itemId)]
      : await this.deps.jellyfin.getSeriesEpisodes(userId, jellyfinToken, itemId);
    const isSyncing = this.isSyncing(userId);
    await this.end(user, key, items, false, (entry) => {
      const isSent = !entry.isFinished && entry.repeat !== undefined;
      // A start that waits may be on its way to AniList right now, and is taken back after it
      if (!entry.isStarted && !isSent && !entry.isWaiting) return null;
      return { ...entry, isStopped: true, isWaiting: isSyncing };
    });
    await this.saveSoon(userId);
  }

  private async end(
    user: RewatchUser,
    key: string,
    items: JellyfinItemDto[],
    isFinished: boolean,
    settle: (entry: RewatchEntry) => RewatchEntry | null
  ): Promise<void> {
    const { userId, jellyfinToken } = user;
    const rewatch = this.deps.store.get(userId).running[key];
    if (!rewatch) return;
    const lost = findLostMarks(rewatch, items, isFinished);
    this.deps.store.update(userId, (all) => {
      delete all.running[key];
      for (const [id, entry] of Object.entries(all.entries)) {
        if (entry.title !== key) continue;
        const rest = settle(entry);
        if (rest) all.entries[id] = { ...rest, isOver: true };
        else delete all.entries[id];
      }
    });
    await Promise.all(
      lost.map(({ item, at }) =>
        this.deps.jellyfin
          .setPlayed(userId, jellyfinToken, item.Id, at)
          .catch((err) => console.warn('[rewatch] could not bring back a mark:', err))
      )
    );
  }

  private forgetPlaying(userId: string): void {
    for (const key of this.playing.keys()) {
      if (key.startsWith(`${userId}:`)) this.playing.delete(key);
    }
  }

  private async endWhenDone(user: RewatchUser, key: string, items: JellyfinItemDto[]): Promise<void> {
    const rewatch = this.deps.store.get(user.userId).running[key];
    if (!rewatch || !isLastEpisodeDone(rewatch, items)) return;
    try {
      await this.end(user, key, items, true, (entry) => (entry.isFinished ? null : entry));
    } catch (err) {
      console.warn('[rewatch] could not end it:', err);
    }
  }

  /** Follows what is played. Does nothing for a title that is not watched again. */
  async recordPlay(
    user: RewatchUser,
    itemId: string,
    positionTicks: number,
    thresholds: WatchThresholds
  ): Promise<void> {
    const { userId, jellyfinToken } = user;
    if (Object.keys(this.deps.store.get(userId).running).length === 0) return;
    const { jellyfin, store } = this.deps;
    const playingKey = `${userId}:${itemId}`;
    const item = this.playing.get(playingKey) ?? (await jellyfin.getItem(userId, jellyfinToken, itemId));
    if (this.playing.size > 100) this.playing.clear();
    this.playing.set(playingKey, item);
    const found = this.find(userId, item.SeriesId ?? item.Id);
    const place = placeOf(item);
    if (!found || !found[1].seasons.includes(place.season)) return;
    const [key, rewatch] = found;
    if (rewatch.episodes[keyOf(place.season, place.number)]?.isDone) return;
    const at = new Date().toISOString();
    const isDone = Boolean(item.RunTimeTicks) && (positionTicks / item.RunTimeTicks!) * 100 >= thresholds.maxResumePct;
    if (!isDone) return void savePlayProgress(store, userId, key, place, positionTicks, at);
    // Read now, since the end compares the marks from before with the ones in Jellyfin
    const reading: Promise<JellyfinItemDto[]> = rewatch.isMovie
      ? jellyfin.getItem(userId, jellyfinToken, itemId).then((movie) => [movie])
      : jellyfin.getSeriesEpisodes(userId, jellyfinToken, rewatch.itemId);
    // Without an answer the episode still counts, and the rewatch ends when the library is read
    const items = await reading.catch(() => null);
    if (store.get(userId).running[key]?.startedAt !== rewatch.startedAt) return;
    this.finishEpisode(user, key, item, at);
    if (items) await this.endWhenDone(user, key, items);
  }

  /** Marks episodes by hand in the rewatch they belong to. */
  async mark(
    user: RewatchUser,
    itemId: string,
    all: JellyfinItemDto[],
    chosen: JellyfinItemDto[],
    watched: boolean,
    at: string
  ): Promise<Set<string>> {
    const found = this.find(user.userId, itemId);
    if (!found) return new Set();
    const [key, { seasons }] = found;
    const own = chosen.filter((item) => seasons.includes(placeOf(item).season));
    for (const item of own) {
      const { season, number } = placeOf(item);
      if (watched) this.finishEpisode(user, key, item, at);
      else {
        this.deps.store.update(user.userId, (saved) => {
          saved.running[key].episodes[keyOf(season, number)] = { at, ticks: 0, isUnseen: true };
        });
      }
    }
    if (watched && own.length > 0) await this.endWhenDone(user, key, all);
    return new Set(own.map((item) => item.Id));
  }

  private finishEpisode(user: RewatchUser, key: string, item: JellyfinItemDto, at: string): void {
    const { season, number, lastNumber } = placeOf(item);
    const rewatch = this.deps.store.get(user.userId).running[key];
    this.deps.store.update(user.userId, (all) => {
      all.running[key].episodes[keyOf(season, number)] = { at, isDone: true };
    });
    this.note(user.userId, key, `jf-${rewatch.itemId}`, season, lastNumber, lastNumber);
  }

  private note(userId: string, title: string, titleId: string, season: number, episode: number, finished: number): number | null {
    return noteEntryProgress({ store: this.deps.store, profiles: this.deps.profiles, userId, title, titleId, season, episode, finished, isSyncing: this.isSyncing(userId) });
  }

  /** Saves a finished episode on AniList when it belongs to a rewatch. */
  async saveEpisode(
    userId: string,
    seasonKey: string,
    mediaId: number,
    progress: number
  ): Promise<AniListScrobbleResult | null> {
    const known = this.deps.store.get(userId).entries[mediaId];
    const isLast = known?.isOver && !known.isStopped && known.progress === progress;
    if (!this.isRunning(userId, seasonKey) && !isLast) return null;
    this.deps.store.update(userId, (all) => {
      const old = all.entries[mediaId];
      all.entries[mediaId] = {
        ...old,
        title: seasonKey.split(':')[0],
        progress: Math.max(progress, old?.progress ?? 0),
        isWaiting: true,
      };
    });
    return this.inTurn(userId, () => this.saveEntryNow(userId, String(mediaId)));
  }

  private inTurn<T>(userId: string, save: () => Promise<T>): Promise<T> {
    const result = (this.saving.get(userId) ?? Promise.resolve()).catch(() => undefined).then(save);
    this.saving.set(userId, result);
    return result;
  }

  /** Changes an entry the way the user set it by hand. */
  async change<T extends { status: AniListStatus | null }>(
    user: RewatchUser,
    mediaIds: number[],
    itemId: string | undefined,
    save: () => Promise<T>,
    seen: number[] = []
  ): Promise<T> {
    const { userId, jellyfinToken } = user;
    const { jellyfin, store, history } = this.deps;
    const result = await this.inTurn(userId, async () => {
      const saved = await save();
      clearChangedEntries(store, userId, mediaIds, saved.status);
      return saved;
    });
    if (!itemId || !result.status) return result;
    try {
      const item = await jellyfin.getItem(userId, jellyfinToken, itemId);
      const episodes =
        item.Type === 'Movie'
          ? [item]
          : await jellyfin.getSeriesEpisodes(userId, jellyfinToken, itemId);
      const matched = await history.match(userId, item, episodes);
      const parts = matched.match.parts.filter(
        ({ mediaId }) => mediaId !== null && mediaIds.includes(mediaId)
      );
      await this.followList(user, [{ ...matched, match: { ...matched.match, parts } }], seen);
    } catch (err) {
      console.warn('[rewatch] could not follow the changed entry:', err);
    }
    return result;
  }

  private saveEntryNow(userId: string, id: string): Promise<AniListScrobbleResult | null> { return saveRewatchEntryNow(this.deps, userId, id); }
  private async saveSoon(userId: string): Promise<void> {
    await Promise.race([this.saveWaiting(userId), new Promise((done) => setTimeout(done, SAVE_WAIT_MS))]);
  }
  private followList(user: RewatchUser, matched: MatchedTitle[], seenByHand: number[] = []): Promise<unknown> {
    const ends: Promise<void>[] = [];
    followListMatches(this.deps.store, user, matched, seenByHand, (u, key, items) => {
      ends.push(this.endWhenDone(u, key, items));
    });
    return Promise.all(ends);
  }

  /** Saves what AniList has not heard yet. After a failure, it is tried again later. */
  async saveWaiting(userId: string): Promise<void> {
    if (Date.now() < (this.retryAt.get(userId) ?? 0)) return;
    const waiting = Object.entries(this.deps.store.get(userId).entries).filter(
      ([, entry]) => entry.isWaiting
    );
    for (const [id] of waiting) {
      try {
        await this.inTurn(userId, () => this.saveEntryNow(userId, id));
      } catch (err) {
        this.retryAt.set(userId, Date.now() + RETRY_MS);
        console.warn('[rewatch] AniList was not reached, trying again later:', err);
        return;
      }
    }
  }

  /** For another AniList account, or none. What is watched again here goes on. */
  forgetEntries(userId: string): void {
    if (Object.keys(this.deps.store.get(userId).entries).length === 0) return;
    this.deps.store.update(userId, (all) => {
      all.entries = {};
    });
  }
}
