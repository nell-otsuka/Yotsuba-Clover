import type { Rewatch, RewatchEntry, RewatchStore } from '../store/rewatchStore.js';
import type { UserProfileStore } from '../store/userProfileStore.js';
import type { AniListClient, AniListScrobbleResult } from './anilistClient.js';
import { AniListHistory, MatchedTitle, toTitle } from './anilistHistory.js';
import { LibraryEpisode, LibraryTitle, MatchedPart, partOf } from './anilistLibraryMatch.js';
import { findSavedPart } from './anilistParts.js';
import type { JellyfinClient, JellyfinItemDto, WatchThresholds } from './jellyfinClient.js';
import type { LoadedLibrary } from './libraryLoader.js';
import type { AniListStatus } from './anilistProgress.js';
import type { RewatchView } from './watchState.js';

/** After a failure, AniList gets this much time to recover. */
const RETRY_MS = 60_000;
/** Starting and stopping do not wait longer than this for AniList. */
const SAVE_WAIT_MS = 2_500;
/** Jellyfin and this server write the same play at slightly different times. */
const SAME_PLAY_MS = 60_000;

interface User {
  userId: string;
  jellyfinToken: string;
}

interface PlayedEpisode {
  item: JellyfinItemDto;
  season: number;
  number: number;
  lastNumber: number;
}

const keyOf = (season: number, number: number) => `${season}:${number}`;

function placeOf(item: JellyfinItemDto): PlayedEpisode {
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

/**
 * Watching a title again. It only starts when the user starts it, here or with `Rewatching` on
 * AniList. A rewatch has its own progress next to the marks in Jellyfin, which stay as they are.
 */
export class Rewatches {
  /** Items that are playing, so not every report asks Jellyfin what it is. */
  private readonly playing = new Map<string, JellyfinItemDto>();
  private readonly retryAt = new Map<string, number>();
  /** Changes on AniList happen one after the other for each user. */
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

  // What the app shows

  /** The items of a title as they are in its rewatch. */
  view(
    userId: string,
    itemId: string,
    items: JellyfinItemDto[]
  ): { items: JellyfinItemDto[]; rewatch?: RewatchView } {
    const rewatch = this.find(userId, itemId)?.[1];
    if (!rewatch) return { items };
    return {
      items: items.map((item) => {
        if (!rewatch.seasons.includes(placeOf(item).season)) return item;
        const episode = this.newestPlay(rewatch, item);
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

  /** The episode in this rewatch. Another Jellyfin app may have played it more recently. */
  private newestPlay(rewatch: Rewatch, item: JellyfinItemDto) {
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

  /**
   * Brings a library that is about to be shown up to date: follows the user's AniList list, and
   * shows the titles in a rewatch as they are in it.
   */
  fill(user: User, libraries: LoadedLibrary[], matched: MatchedTitle[]): Map<string, RewatchView> {
    const views = new Map<string, RewatchView>();
    try {
      this.followList(user, matched);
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
      // The library is more important than a rewatch
      console.warn('[rewatch] could not read what is watched again:', err);
    }
    void this.saveWaiting(user.userId).catch(() => undefined);
    return views;
  }

  /** Keeps up with a replaced file, and with what was played in another Jellyfin app. */
  private followFiles(user: User, item: JellyfinItemDto, episodes: JellyfinItemDto[]): void {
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
    const finished = episodes.filter((ep) => {
      const { season, number } = placeOf(ep);
      return (
        rewatch.seasons.includes(season) &&
        !rewatch.episodes[keyOf(season, number)]?.isDone &&
        this.newestPlay(rewatch, ep)?.isDone
      );
    });
    for (const ep of finished) this.finishEpisode(user, key, ep, ep.UserData!.LastPlayedDate!);
    if (finished.length > 0) this.endWhenDone(user, key, episodes);
  }

  // Starting and stopping

  /** Starts over with the given seasons, or with everything that is installed. */
  async start(user: User, itemId: string, wanted?: number[]): Promise<boolean> {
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
    this.begin(userId, title, episodes, seasons, now);
    const first = title.episodes.find((ep) => ep.season === seasons[0])!;
    this.note(userId, title.key, title.id, first.season, first.number, 0);
    await this.saveSoon(userId);
    return Boolean(store.get(userId).running[title.key]);
  }

  private begin(
    userId: string,
    title: LibraryTitle,
    items: JellyfinItemDto[],
    seasons: number[],
    sortedAt: string
  ): void {
    const before = Object.fromEntries(
      items
        .map(placeOf)
        .filter(({ item, season }) => item.UserData?.Played && seasons.includes(season))
        .map(({ item, season, number }) => [
          keyOf(season, number),
          item.UserData?.LastPlayedDate ?? sortedAt,
        ])
    );
    this.deps.store.update(userId, (all) => {
      const old = all.running[title.key];
      for (const [id, entry] of Object.entries(all.entries)) {
        if (entry.title !== title.key) continue;
        // What AniList already knows as Rewatching goes on, everything else starts anew
        if (entry.isStarted) all.entries[id] = { title: title.key, progress: 0, isStarted: true };
        else delete all.entries[id];
      }
      all.running[title.key] = {
        itemId: title.id.replace(/^jf-/, ''),
        isMovie: title.isMovie,
        seasons,
        startedAt: new Date().toISOString(),
        sortedAt,
        episodes: {},
        before: { ...old?.before, ...before },
      };
    });
  }

  /** Stops a rewatch, which brings back what was seen before. */
  async stop(user: User, itemId: string): Promise<void> {
    const { userId, jellyfinToken } = user;
    const found = this.find(userId, itemId);
    if (!found) return;
    const [key, rewatch] = found;
    const items = rewatch.isMovie
      ? [await this.deps.jellyfin.getItem(userId, jellyfinToken, itemId)]
      : await this.deps.jellyfin.getSeriesEpisodes(userId, jellyfinToken, itemId);
    const isSyncing = this.isSyncing(userId);
    await this.end(user, key, items, false, (entry) => {
      // With a count, the start was sent, even when the answer was lost
      const isSent = !entry.isFinished && entry.repeat !== undefined;
      if (!entry.isStarted && !isSent) return null;
      return { ...entry, isStopped: true, isWaiting: isSyncing };
    });
    await this.saveSoon(userId);
  }

  /** Ends a rewatch. `settle` says what is left to do for an entry, if anything. */
  private async end(
    user: User,
    key: string,
    items: JellyfinItemDto[],
    isFinished: boolean,
    settle: (entry: RewatchEntry) => RewatchEntry | null
  ): Promise<void> {
    const { userId, jellyfinToken } = user;
    const rewatch = this.deps.store.get(userId).running[key];
    if (!rewatch) return;
    // Playing changes the dates, and another app may have taken a mark away
    const lost = items.map(placeOf).flatMap(({ item, season, number }) => {
      const at = rewatch.before[keyOf(season, number)];
      const isSame = item.UserData?.Played && timeOf(item.UserData.LastPlayedDate) === timeOf(at);
      const isLost = isFinished ? !item.UserData?.Played : !isSame;
      return at && isLost ? [{ item, at }] : [];
    });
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

  /** The last installed episode is the end, also when one before it was skipped. */
  private endWhenDone(user: User, key: string, items: JellyfinItemDto[]): void {
    const rewatch = this.deps.store.get(user.userId).running[key];
    if (!rewatch) return;
    const last = items
      .filter((item) => item.LocationType !== 'Virtual')
      .map(placeOf)
      .filter(({ season, number }) => number > 0 && rewatch.seasons.includes(season))
      .sort((a, b) => a.season - b.season || a.number - b.number)
      .at(-1);
    if (last && !rewatch.episodes[keyOf(last.season, last.number)]?.isDone) return;
    this.end(user, key, items, true, (entry) => (entry.isFinished ? null : entry)).catch((err) =>
      console.warn('[rewatch] could not end it:', err)
    );
  }

  // Playing

  /** Follows what is played. Does nothing for a title that is not watched again. */
  async recordPlay(
    user: User,
    itemId: string,
    positionTicks: number,
    thresholds: WatchThresholds
  ): Promise<void> {
    const { userId, jellyfinToken } = user;
    if (Object.keys(this.deps.store.get(userId).running).length === 0) return;
    const item =
      this.playing.get(itemId) ?? (await this.deps.jellyfin.getItem(userId, jellyfinToken, itemId));
    if (this.playing.size > 100) this.playing.clear();
    this.playing.set(itemId, item);

    const found = this.find(userId, item.SeriesId ?? item.Id);
    const { season, number } = placeOf(item);
    if (!found || !found[1].seasons.includes(season)) return;
    const [key, rewatch] = found;
    if (rewatch.episodes[keyOf(season, number)]?.isDone) return;

    const at = new Date().toISOString();
    const isDone =
      Boolean(item.RunTimeTicks) &&
      (positionTicks / item.RunTimeTicks!) * 100 >= thresholds.maxResumePct;
    if (!isDone) {
      this.deps.store.update(userId, (all) => {
        const { episodes } = all.running[key];
        const { isUnseen } = episodes[keyOf(season, number)] ?? {};
        episodes[keyOf(season, number)] = {
          at,
          ticks: positionTicks,
          ...(isUnseen ? { isUnseen } : {}),
        };
      });
      return;
    }
    this.finishEpisode(user, key, item, at);
    const items = rewatch.isMovie
      ? [item]
      : await this.deps.jellyfin.getSeriesEpisodes(userId, jellyfinToken, rewatch.itemId);
    this.endWhenDone(user, key, items);
  }

  /**
   * Marks episodes by hand in the rewatch they belong to. Answers with the ids of those, and
   * leaves everything else alone.
   */
  mark(
    user: User,
    itemId: string,
    all: JellyfinItemDto[],
    chosen: JellyfinItemDto[],
    watched: boolean,
    at: string
  ): Set<string> {
    const found = this.find(user.userId, itemId);
    if (!found) return new Set();
    const [key, { seasons }] = found;
    const own = chosen.filter((item) => seasons.includes(placeOf(item).season));
    for (const item of own) {
      const { season, number } = placeOf(item);
      if (watched) this.finishEpisode(user, key, item, at);
      else {
        this.deps.store.update(user.userId, (saved) => {
          saved.running[key].episodes[keyOf(season, number)] = {
            at,
            ticks: 0,
            isUnseen: true,
          };
        });
      }
    }
    if (watched && own.length > 0) this.endWhenDone(user, key, all);
    return new Set(own.map((item) => item.Id));
  }

  private finishEpisode(user: User, key: string, item: JellyfinItemDto, at: string): void {
    const { season, number, lastNumber } = placeOf(item);
    const rewatch = this.deps.store.get(user.userId).running[key];
    this.deps.store.update(user.userId, (all) => {
      all.running[key].episodes[keyOf(season, number)] = { at, isDone: true };
    });
    this.note(user.userId, key, `jf-${rewatch.itemId}`, season, lastNumber, lastNumber);
  }

  // AniList

  /** Remembers how far an entry is. It is saved right away or later, when the user wants that. */
  private note(
    userId: string,
    title: string,
    titleId: string,
    season: number,
    episode: number,
    finished: number
  ): number | null {
    const matches = this.deps.profiles.getAniListMatches(userId);
    const part = findSavedPart(matches, `${title}:${season}`, `${titleId}:${season}`, episode);
    const mediaId = part?.match.mediaId;
    if (!part || !mediaId) return null;
    const progress = finished > 0 ? Math.max(0, finished - part.startsAt + 1) : 0;
    this.deps.store.update(userId, (all) => {
      const old = all.entries[mediaId];
      if (old?.isFinished || old?.isStopped) return;
      all.entries[mediaId] = {
        ...old,
        title,
        progress: Math.max(progress, old?.progress ?? 0),
        isWaiting: this.isSyncing(userId) || old?.isWaiting,
      };
    });
    return mediaId;
  }

  /**
   * Saves a finished episode on AniList when it belongs to a rewatch. Answers with null when it
   * does not, so it is saved like any other episode.
   */
  async saveEpisode(
    userId: string,
    seasonKey: string,
    mediaId: number,
    progress: number
  ): Promise<AniListScrobbleResult | null> {
    const known = this.deps.store.get(userId).entries[mediaId];
    // The last episode ends the rewatch, which can be before AniList hears about it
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
    return this.saveEntry(userId, String(mediaId));
  }

  /** Runs after everything that is still being saved for this user. */
  private inTurn<T>(userId: string, save: () => Promise<T>): Promise<T> {
    const result = (this.saving.get(userId) ?? Promise.resolve())
      .catch(() => undefined)
      .then(save);
    this.saving.set(userId, result);
    return result;
  }

  private saveEntry(userId: string, mediaId: string): Promise<AniListScrobbleResult | null> {
    return this.inTurn(userId, () => this.saveEntryNow(userId, mediaId));
  }

  /**
   * Changes an entry the way the user set it by hand, which counts more than anything that still
   * waits to be saved. `Rewatching` starts a rewatch here too, and another status ends it. A season
   * can be several entries, and `seen` are those that the rewatch is through with.
   */
  async change<T extends { status: AniListStatus | null }>(
    user: User,
    mediaIds: number[],
    itemId: string | undefined,
    save: () => Promise<T>,
    seen: number[] = []
  ): Promise<T> {
    const { userId, jellyfinToken } = user;
    const { jellyfin, store, history } = this.deps;
    const result = await this.inTurn(userId, async () => {
      const saved = await save();
      const known = mediaIds.filter((id) => store.get(userId).entries[id]);
      if (known.length > 0) {
        store.update(userId, (all) => {
          for (const id of known) {
            const { isWaiting: _, repeat: __, ...rest } = all.entries[id];
            if (saved.status) all.entries[id] = rest;
            else delete all.entries[id];
          }
        });
      }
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
      this.followList(user, [{ ...matched, match: { ...matched.match, parts } }], seen);
    } catch (err) {
      // The entry is saved, and the next look at the list tries this again
      console.warn('[rewatch] could not follow the changed entry:', err);
    }
    return result;
  }

  private async saveEntryNow(userId: string, id: string): Promise<AniListScrobbleResult | null> {
    const { store, profiles, anilist, history } = this.deps;
    const token = profiles.getPrefs(userId).anilistToken;
    const entry = store.get(userId).entries[id];
    if (!token || !entry?.isWaiting) return null;
    const mediaId = Number(id);
    const isMovie =
      Boolean(store.get(userId).running[entry.title]?.isMovie) || /-movie-/.test(entry.title);
    const result = await anilist.saveRewatch(token, mediaId, { ...entry, isMovie }, (repeat) =>
      // Known before it is counted, so a lost answer never counts it twice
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
      // Nothing is left to do, unless the entry still says Rewatching
      if (now.isOver && !now.isWaiting && !now.isStarted) delete all.entries[id];
    });
    return result;
  }

  /** Saves what AniList has not heard yet. After a failure, it is tried again later. */
  async saveWaiting(userId: string): Promise<void> {
    if (Date.now() < (this.retryAt.get(userId) ?? 0)) return;
    const waiting = Object.entries(this.deps.store.get(userId).entries).filter(
      ([, entry]) => entry.isWaiting
    );
    for (const [id] of waiting) {
      try {
        await this.saveEntry(userId, id);
      } catch (err) {
        this.retryAt.set(userId, Date.now() + RETRY_MS);
        console.warn('[rewatch] AniList was not reached, trying again later:', err);
        return;
      }
    }
  }

  private async saveSoon(userId: string): Promise<void> {
    await Promise.race([
      this.saveWaiting(userId),
      new Promise((done) => setTimeout(done, SAVE_WAIT_MS)),
    ]);
  }

  /** For another AniList account, or none. What is watched again here goes on. */
  forgetEntries(userId: string): void {
    if (Object.keys(this.deps.store.get(userId).entries).length === 0) return;
    this.deps.store.update(userId, (all) => {
      all.entries = {};
    });
  }

  /** Starts, continues and ends rewatches like the user did on AniList. */
  private followList(user: User, matched: MatchedTitle[], seenByHand: number[] = []): void {
    const { userId } = user;
    for (const { title, items, match } of matched) {
      // What is watched again by hand comes first, since that can start the rewatch
      const isLater = (part: MatchedPart) =>
        Number(seenByHand.length > 0 && part.entry?.status !== 'REPEATING');
      for (const part of [...match.parts].sort((a, b) => isLater(a) - isLater(b))) {
        if (!part.entry) continue;
        const { id, status, progress, seenAt } = part.entry;
        const known = this.deps.store.get(userId).entries[id];
        // What was done here goes first, and the list may not show it yet
        if (known?.isWaiting) continue;
        const isRewatching = status === 'REPEATING';
        if (!isRewatching && !known?.isStarted && !seenByHand.includes(id)) continue;
        if (known?.isOver) {
          if (!isRewatching) this.deps.store.update(userId, (all) => void delete all.entries[id]);
          continue;
        }
        const isPaused = status === 'PAUSED' || status === 'DROPPED';
        if (isPaused) continue;

        const own = title.episodes.filter((ep) => partOf(match.parts, ep) === part);
        const seen = isRewatching
          ? own.filter((ep) => ep.lastNumber < part.startsAt + progress)
          : own;
        const all = [...items.values()];
        const running = this.deps.store.get(userId).running[title.key];
        if (!running?.seasons.includes(part.season)) {
          // Nothing to watch, or everything that is installed was seen again
          if (!isRewatching || seen.length === own.length) continue;
          if (running) this.addSeason(userId, title.key, part.season, all);
          else this.begin(userId, title, all, [part.season], seenAt);
        }
        this.followEntry(userId, title.key, id, seen, isRewatching, seenAt);
        this.endWhenDone(user, title.key, all);
      }
    }
  }

  private addSeason(userId: string, key: string, season: number, items: JellyfinItemDto[]): void {
    this.deps.store.update(userId, (all) => {
      const rewatch = all.running[key];
      rewatch.seasons = [...rewatch.seasons, season].sort((a, b) => a - b);
      for (const { item, season: s, number } of items.map(placeOf)) {
        if (s === season && item.UserData?.Played) {
          rewatch.before[keyOf(s, number)] = item.UserData.LastPlayedDate ?? rewatch.startedAt;
        }
      }
    });
  }

  private followEntry(
    userId: string,
    key: string,
    mediaId: number,
    seen: LibraryEpisode[],
    isRewatching: boolean,
    at: string
  ): void {
    const { running, entries } = this.deps.store.get(userId);
    const news = seen.filter((ep) => {
      const own = running[key].episodes[keyOf(ep.season, ep.number)];
      return !own?.isDone && !own?.isUnseen;
    });
    const known = entries[mediaId];
    if (news.length === 0 && known && Boolean(known.isStarted) === isRewatching) return;
    this.deps.store.update(userId, (all) => {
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
}
