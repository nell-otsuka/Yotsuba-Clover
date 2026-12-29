import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PlaceCards } from '../services/anilistCards.js';
import { AniListClient } from '../services/anilistClient.js';
import { AniListHistory } from '../services/anilistHistory.js';
import { ListEntry } from '../services/anilistLibraryMatch.js';
import { AniListEntry } from '../services/anilistProgress.js';
import { JellyfinClient, JellyfinItemDto } from '../services/jellyfinClient.js';
import { loadLibraries } from '../services/libraryLoader.js';
import { Rewatches } from '../services/rewatches.js';
import { MarkChoice, WatchMarks } from '../services/watchMarks.js';
import { WatchedSaves } from '../services/watchedSaves.js';
import { titleWatchState } from '../services/watchState.js';
import { AniListHistoryStore } from '../store/anilistHistoryStore.js';
import { RewatchStore } from '../store/rewatchStore.js';
import { UserProfileStore } from '../store/userProfileStore.js';
import { WaitingSaveStore } from '../store/waitingSaveStore.js';

vi.mock('../utils/sleep.js', () => ({ sleep: async () => undefined }));

const user = { userId: 'u1', jellyfinToken: 't' };
const THRESHOLDS = { minResumePct: 5, maxResumePct: 90, minResumeDurationSeconds: 60 };
const LENGTH = 1000 * 10_000_000;
const SEEN_AT = '2023-05-01T12:00:00.000Z';
const settle = () => new Promise((done) => setTimeout(done, 10));

/** Two seasons of three episodes, all seen a while ago, and a movie. */
class FakeJellyfin {
  readonly data = new Map<string, NonNullable<JellyfinItemDto['UserData']>>();
  readonly setPlayed = vi.fn(async (_u: string, _t: string, id: string, at: string | null) => {
    this.data.set(id, at ? { Played: true, LastPlayedDate: at } : { Played: false });
  });
  private readonly show: JellyfinItemDto = {
    Id: 'show',
    Name: 'Paper Fox',
    Type: 'Series',
    ProductionYear: 2021,
    ProviderIds: { Tmdb: '9' },
  };
  private readonly movie: JellyfinItemDto = {
    Id: 'movie',
    Name: 'Night Train',
    Type: 'Movie',
    ProductionYear: 2020,
    ProviderIds: { Tmdb: '5' },
    RunTimeTicks: LENGTH,
  };

  constructor() {
    for (const id of ['s1e1', 's1e2', 's1e3', 's2e1', 's2e2', 's2e3', 'movie']) {
      this.data.set(id, { Played: true, LastPlayedDate: '2022-01-01T00:00:00Z' });
    }
  }

  private episode(id: string): JellyfinItemDto {
    const [season, number] = id.match(/\d/g)!.map(Number);
    return {
      Id: id,
      Name: id,
      Type: 'Episode',
      SeriesId: 'show',
      ParentIndexNumber: season,
      IndexNumber: number,
      PremiereDate: `202${season}-01-0${number}T00:00:00Z`,
      RunTimeTicks: LENGTH,
      UserData: { ...this.data.get(id) },
    };
  }

  getSeriesEpisodes = async () =>
    [...this.data.keys()].filter((id) => id !== 'movie').map((id) => this.episode(id));
  getItem = async (_u: string, _t: string, id: string) =>
    id === 'show'
      ? this.show
      : id === 'movie'
        ? { ...this.movie, UserData: { ...this.data.get(id) } }
        : this.episode(id);
  getUserViews = async () => [{ Id: 'l', Name: 'Anime', CollectionType: undefined }];
  getLibraryItems = async () => [this.show, await this.getItem('', '', 'movie')];
  getLibraryEpisodes = () => this.getSeriesEpisodes();
}

/** Answers like AniList, with a list that can be changed there too. */
class FakeAniList {
  isDown = false;
  loseAnswer = false;
  readonly list = new Map<number, AniListEntry>();
  readonly saved: Record<string, unknown>[] = [];

  private media(id: number) {
    const isMovie = id === 3;
    const title = { romaji: `Entry ${id}` };
    const format = isMovie ? 'MOVIE' : 'TV';
    return { id, format, episodes: isMovie ? 1 : 3, title, coverImage: null };
  }

  fetch = async (_url: unknown, init?: RequestInit) => {
    if (this.isDown) throw new Error('down');
    const { query, variables } = JSON.parse(String(init?.body));
    const id = variables.mediaId as number;
    if (query.includes('SaveMediaListEntry')) {
      this.saved.push(variables);
      const { progress, status, repeat } = variables;
      const old = this.list.get(id) ?? { status: 'CURRENT', progress: 0 };
      this.list.set(id, {
        status: status ?? old.status,
        progress: progress ?? old.progress,
        repeat: repeat ?? old.repeat,
      });
      if (this.loseAnswer) throw new Error('lost');
      const media = { ...this.media(id), relations: { edges: [] } };
      const saved = { mediaId: id, updatedAt: 0, completedAt: null, ...this.list.get(id), media };
      return Response.json({ data: { SaveMediaListEntry: saved } });
    }
    return Response.json({
      data: { Media: { ...this.media(id), mediaListEntry: this.list.get(id) ?? null } },
    });
  };
}

describe('watching again', () => {
  let dir: string;
  let jellyfin: FakeJellyfin;
  let online: FakeAniList;
  let profiles: UserProfileStore;
  let store: RewatchStore;
  let copies: AniListHistoryStore;
  let history: AniListHistory;
  let rewatches: Rewatches;

  const build = (placeCards?: PlaceCards) => {
    const anilist = new AniListClient();
    store = new RewatchStore(dir);
    const client = jellyfin as unknown as JellyfinClient;
    history = new AniListHistory({
      anilist: {
        getList: async () =>
          [...online.list].map(([id, entry]): ListEntry => ({
            id,
            ...entry,
            title: `Entry ${id}`,
            names: [],
            episodes: id === 3 ? 1 : 3,
            format: 'TV',
            year: 2021,
            seenAt: SEEN_AT,
            cover: null,
            neighbours: [],
          })),
      },
      jellyfin: client,
      profiles,
      store: copies,
      getLibraryUses: () => ({ l: 'anime' }),
      placeCards,
    });
    rewatches = new Rewatches({ jellyfin: client, anilist, profiles, history, store });
  };

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rewatches-'));
    jellyfin = new FakeJellyfin();
    online = new FakeAniList();
    vi.stubGlobal('fetch', online.fetch);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    profiles = new UserProfileStore(dir, { syncplayServer: '' });
    copies = new AniListHistoryStore(dir);
    build();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  const connect = (patch = {}) => {
    profiles.updatePrefs('u1', {
      anilistConnected: true,
      anilistToken: 'tok',
      anilistUsername: 'mika',
      anilistAutoSync: true,
      anilistHistory: true,
      ...patch,
    });
    const match = { localTitle: '', season: 1, confirmed: true };
    profiles.setAniListMatch('u1', 'tmdb-tv-9:1', { ...match, mediaId: 1 });
    profiles.setAniListMatch('u1', 'tmdb-tv-9:2', { ...match, mediaId: 2, season: 2 });
    profiles.setAniListMatch('u1', 'tmdb-movie-5:1', { ...match, mediaId: 3 });
    for (const id of [1, 2]) online.list.set(id, { status: 'COMPLETED', progress: 3, repeat: 1 });
    online.list.set(3, { status: 'COMPLETED', progress: 1, repeat: 0 });
  };

  const createSaves = () =>
    new WatchedSaves({
      anilist: new AniListClient(), profiles, history, store: new WaitingSaveStore(dir), rewatches: store,
    });

  /** Opens the library, after AniList was read again. */
  const open = async () => {
    copies.update('u1', { fetchedAt: '2020-01-01T00:00:00Z' });
    const libraries = await loadLibraries(jellyfin as unknown as JellyfinClient, user, {
      l: 'anime',
    });
    const { titles } = await history.fill(user, libraries);
    const running = rewatches.fill(user, libraries, titles);
    await settle();
    const { items, episodesBySeries } = libraries[0];
    return Object.fromEntries(
      items.map((item) => [
        item.Id,
        titleWatchState(
          item,
          episodesBySeries.get(item.Id) ?? [],
          THRESHOLDS,
          running.get(item.Id)
        ),
      ])
    );
  };
  const play = async (id: string, percent = 100) => {
    await rewatches.recordPlay(user, id, (LENGTH * percent) / 100, THRESHOLDS);
    await settle();
  };
  /** Plays an episode to the end, like the player does. */
  const finish = async (id: string, seasonKey: string, mediaId: number, episode: number) => {
    await play(id);
    return rewatches.saveEpisode('u1', seasonKey, mediaId, episode);
  };
  const isRunning = () => Object.keys(store.get('u1').running).length > 0;

  it.each([true, false])('starts and ends with a status set by hand', async (anilistHistory) => {
    connect({ anilistHistory });
    await open();
    const set = (status: AniListEntry['status'], progress: number, repeat = 1) =>
      rewatches.change(user, [2], 'show', async () => {
        const saved = await new AniListClient().saveEdit('tok', 2, {
          status,
          progress,
          repeat,
          score: 8,
        });
        history.noteSaved('u1', 2, saved);
        return saved;
      });
    await set('REPEATING', 0);
    expect((await open()).show).toMatchObject({ resumeSeason: 2, resumeEpisode: 1 });
    expect(online.list.get(1)?.status).toBe('COMPLETED');
    expect(online.saved).toHaveLength(1);

    await finish('s2e1', 'tmdb-tv-9:2', 2, 1);
    expect(online.list.get(2)).toMatchObject({ status: 'REPEATING', progress: 1 });
    await set('COMPLETED', 3, 2);
    expect(online.list.get(2)).toMatchObject({ status: 'COMPLETED', progress: 3, repeat: 2 });
    expect(isRunning()).toBe(false);
    await open();
    expect(online.saved).toHaveLength(3);
  });

  it('starts, moves on and ends by hand in a season of two entries', async () => {
    connect();
    const second = { localTitle: '', season: 2, confirmed: true, mediaId: 4, startsAt: 3 };
    profiles.setAniListMatch('u1', 'tmdb-tv-9:2@3', second);
    online.list.set(4, { status: 'COMPLETED', progress: 3, repeat: 1 });
    await open();
    const set = (changes: [number, AniListEntry['status'], number][], seen: number[]) =>
      rewatches.change(
        user,
        [2, 4],
        'show',
        async () => {
          for (const [id, status, progress] of changes) {
            online.list.set(id, { status, progress, repeat: 1 });
            history.noteSaved('u1', id, { status, progress });
          }
          return { status: 'REPEATING' as const };
        },
        seen
      );
    // Right into the second entry
    await set([[4, 'REPEATING', 0]], [2]);
    expect((await open()).show).toMatchObject({ resumeSeason: 2, resumeEpisode: 3 });
    await set([[4, 'COMPLETED', 3]], [2, 4]);
    expect(isRunning()).toBe(false);

    // Ended while only the first one was being watched again
    await set([[2, 'REPEATING', 1]], []);
    expect((await open()).show).toMatchObject({ resumeSeason: 2, resumeEpisode: 2 });
    await set([[2, 'COMPLETED', 3]], [2, 4]);
    expect(isRunning()).toBe(false);
    await open();
    expect(online.saved).toEqual([]);
  });

  it('never starts by playing something that was seen', async () => {
    connect();
    await play('s1e1');
    expect(await rewatches.saveEpisode('u1', 'tmdb-tv-9:1', 1, 1)).toBeNull();
    expect((await open()).show.rewatch).toBeUndefined();
    expect(online.saved).toEqual([]);
  });

  it('has its own progress and leaves the marks in Jellyfin alone', async () => {
    await rewatches.start(user, 'show', { seasons: [1] });
    expect((await open()).show).toMatchObject({
      resumeSeason: 1,
      resumeEpisode: 1,
      rewatch: { seasons: [1] },
    });
    await play('s1e1', 50);
    expect((await open()).show).toMatchObject({ resumeEpisode: 1, resumeMinutes: 8 });
    await play('s1e1');
    expect((await open()).show).toMatchObject({ resumeSeason: 1, resumeEpisode: 2 });
    expect(jellyfin.setPlayed).not.toHaveBeenCalled();
    expect(jellyfin.data.get('s1e2')?.Played).toBe(true);
  });

  it('is still there after a restart', async () => {
    await rewatches.start(user, 'show', { seasons: [1] });
    await play('s1e1');
    build();
    expect((await open()).show).toMatchObject({ resumeEpisode: 2, rewatch: { seasons: [1] } });
  });

  it('ends with the last episode, also when one was skipped', async () => {
    await rewatches.start(user, 'show', { seasons: [1] });
    await play('s1e1');
    await play('s1e3');
    expect(isRunning()).toBe(false);
    expect((await open()).show.resumeEpisode).toBeUndefined();
  });

  it('goes on in the next season', async () => {
    await rewatches.start(user, 'show');
    for (const id of ['s1e1', 's1e2', 's1e3']) await play(id);
    expect((await open()).show).toMatchObject({ resumeSeason: 2, resumeEpisode: 1 });
  });

  it('keeps the rewatch of one season when another one is started', async () => {
    await rewatches.start(user, 'show', { seasons: [1] });
    await play('s1e1');
    await rewatches.start(user, 'show', { seasons: [2] });
    expect(Object.values(store.get('u1').running)[0]).toMatchObject({
      seasons: [1, 2], episodes: { '1:1': { isDone: true } },
    });
    await rewatches.start(user, 'show', { seasons: [1] });
    expect(Object.values(store.get('u1').running)[0]).toMatchObject({ seasons: [1, 2], episodes: {} });
  });

  it('counts a finished episode also when Jellyfin fails, and ends once it answers', async () => {
    await rewatches.start(user, 'show', { seasons: [1] });
    vi.spyOn(jellyfin, 'getSeriesEpisodes').mockRejectedValueOnce(new Error('down'));
    await play('s1e3');
    expect(Object.values(store.get('u1').running)[0].episodes['1:3']).toMatchObject({ isDone: true });
    await open();
    expect(isRunning()).toBe(false);
  });

  it('goes on next to a newer season that is still being watched', async () => {
    jellyfin.data.set('s2e3', { Played: false });
    await rewatches.start(user, 'show', { seasons: [1] });
    await play('s1e1');
    expect((await open()).show).toMatchObject({ resumeSeason: 1, resumeEpisode: 2 });
    const later = new Date(Date.now() + 60_000).toISOString();
    jellyfin.data.set('s2e2', { Played: true, LastPlayedDate: later });
    expect((await open()).show).toMatchObject({ resumeSeason: 2, resumeEpisode: 3 });
  });

  it('brings back exactly what was seen when it is stopped', async () => {
    jellyfin.data.set('s1e3', { Played: false });
    const before = (await open()).show;
    await rewatches.start(user, 'show', { seasons: [1] });
    // Another app can take a mark away, and playing changes the date
    jellyfin.data.set('s1e1', { Played: false, PlaybackPositionTicks: 5 });
    jellyfin.data.set('s1e2', { Played: true, LastPlayedDate: new Date().toISOString() });
    await rewatches.stop(user, 'show');
    expect(jellyfin.setPlayed.mock.calls.map((call) => call.slice(2))).toEqual([
      ['s1e1', '2022-01-01T00:00:00Z'],
      ['s1e2', '2022-01-01T00:00:00Z'],
    ]);
    expect((await open()).show).toEqual(before);
  });

  it('follows another Jellyfin app', async () => {
    connect();
    await rewatches.start(user, 'show', { seasons: [1] });
    const later = new Date(Date.now() + 120_000).toISOString();
    // Only looked into
    jellyfin.data.set('s1e1', {
      Played: true,
      LastPlayedDate: later,
      PlaybackPositionTicks: LENGTH / 2,
    });
    expect((await open()).show).toMatchObject({ resumeEpisode: 1, resumeMinutes: 8 });
    jellyfin.data.set('s1e1', { Played: true, LastPlayedDate: later });
    expect((await open()).show).toMatchObject({ resumeEpisode: 2 });
    expect(online.list.get(1)).toMatchObject({ status: 'REPEATING', progress: 1 });
  });

  it('has brought back every lost mark once the last episode is saved', async () => {
    await rewatches.start(user, 'show', { seasons: [1] });
    // Another app took a mark away
    jellyfin.data.set('s1e2', { Played: false });
    const { setPlayed } = jellyfin;
    const save = setPlayed.getMockImplementation()!;
    setPlayed.mockImplementation(async (...args) => {
      await settle();
      await save(...args);
    });
    await rewatches.recordPlay(user, 's1e3', LENGTH, THRESHOLDS);
    expect(jellyfin.data.get('s1e2')).toEqual({ Played: true, LastPlayedDate: '2022-01-01T00:00:00Z' });

    await rewatches.start(user, 'show', { seasons: [2] });
    jellyfin.data.set('s2e1', { Played: false });
    const marks = new WatchMarks({
      jellyfin: jellyfin as unknown as JellyfinClient,
      profiles,
      saves: createSaves(),
      history,
      rewatches,
    });
    await marks.mark(user, 'show', { watched: true, episodes: [{ season: 2, number: 3 }] });
    expect(jellyfin.data.get('s2e1')?.Played).toBe(true);
  });

  it('compares a movie with what Jellyfin has at the end, not when it was started', async () => {
    await rewatches.start(user, 'movie');
    await play('movie', 50);
    jellyfin.data.set('movie', { Played: false });
    await play('movie');
    expect(jellyfin.data.get('movie')?.Played).toBe(true);
  });

  it('reads what is played for each user, and again after starting over', async () => {
    const other = { userId: 'u2', jellyfinToken: 't2' };
    const getItem = vi.spyOn(jellyfin, 'getItem');
    const readsOf = (userId: string) =>
      getItem.mock.calls.filter(([id, , item]) => id === userId && item === 's1e1').length;
    await rewatches.start(user, 'show', { seasons: [1] });
    await rewatches.start(other, 'show', { seasons: [1] });
    for (const who of [user, user, other]) {
      await rewatches.recordPlay(who, 's1e1', LENGTH / 2, THRESHOLDS);
    }
    expect([readsOf('u1'), readsOf('u2')]).toEqual([1, 1]);
    await rewatches.start(user, 'show', { seasons: [1] });
    for (const who of [user, other]) await rewatches.recordPlay(who, 's1e1', LENGTH / 2, THRESHOLDS);
    expect([readsOf('u1'), readsOf('u2')]).toEqual([2, 1]);
  });

  it('watches a movie again', async () => {
    connect();
    await rewatches.start(user, 'movie');
    expect((await open()).movie).toMatchObject({ rewatch: { seasons: [1] } });
    expect((await open()).movie.watched).toBeUndefined();
    await finish('movie', 'tmdb-movie-5:1', 3, 1);
    expect(online.list.get(3)).toEqual({ status: 'COMPLETED', progress: 1, repeat: 1 });
    expect((await open()).movie).toMatchObject({ watched: true });
    expect(isRunning()).toBe(false);
  });

  describe('with AniList', () => {
    beforeEach(() => connect());

    it('sets each season to Rewatching when it is reached, and counts it once', async () => {
      await rewatches.start(user, 'show');
      expect(online.list.get(1)).toEqual({ status: 'REPEATING', progress: 0, repeat: 1 });
      expect(online.list.get(2)?.status).toBe('COMPLETED');
      await finish('s1e1', 'tmdb-tv-9:1', 1, 1);
      expect(online.list.get(1)).toMatchObject({ status: 'REPEATING', progress: 1 });
      await finish('s1e2', 'tmdb-tv-9:1', 1, 2);
      await finish('s1e3', 'tmdb-tv-9:1', 1, 3);
      await rewatches.saveEpisode('u1', 'tmdb-tv-9:1', 1, 3);
      expect(online.list.get(1)).toEqual({ status: 'COMPLETED', progress: 3, repeat: 2 });
      await finish('s2e1', 'tmdb-tv-9:2', 2, 1);
      expect(online.list.get(2)).toMatchObject({ status: 'REPEATING', progress: 1 });
      expect(isRunning()).toBe(true);
    });

    it('goes back to Completed without counting when it is stopped', async () => {
      await rewatches.start(user, 'show', { seasons: [1] });
      await finish('s1e1', 'tmdb-tv-9:1', 1, 1);
      await rewatches.stop(user, 'show');
      expect(online.list.get(1)).toEqual({ status: 'COMPLETED', progress: 3, repeat: 1 });
      expect((await open()).show.rewatch).toBeUndefined();
      expect(store.get('u1').entries).toEqual({});
    });

    it('starts at the same episode when AniList says Rewatching', async () => {
      await open();
      online.list.set(2, { status: 'REPEATING', progress: 1, repeat: 1 });
      expect((await open()).show).toMatchObject({
        resumeSeason: 2,
        resumeEpisode: 2,
        lastPlayedAt: SEEN_AT,
        rewatch: { seasons: [2] },
      });
      await finish('s2e2', 'tmdb-tv-9:2', 2, 2);
      expect(online.list.get(2)).toEqual({ status: 'REPEATING', progress: 2, repeat: 1 });
    });

    it('goes on and ends like it did on AniList', async () => {
      await rewatches.start(user, 'show', { seasons: [1] });
      online.list.set(1, { status: 'REPEATING', progress: 2, repeat: 1 });
      expect((await open()).show).toMatchObject({ resumeEpisode: 3 });
      online.list.set(1, { status: 'COMPLETED', progress: 3, repeat: 2 });
      expect((await open()).show.rewatch).toBeUndefined();
      expect(online.list.get(1)?.repeat).toBe(2);
    });

    it('counts every rewatch, also when the number was raised on AniList meanwhile', async () => {
      const watchAgain = async (between?: () => void) => {
        await rewatches.start(user, 'show', { seasons: [1] });
        await play('s1e1');
        await open();
        between?.();
        await play('s1e3');
        await open();
        return online.list.get(1);
      };
      expect(await watchAgain()).toEqual({ status: 'COMPLETED', progress: 3, repeat: 2 });
      expect(await watchAgain()).toEqual({ status: 'COMPLETED', progress: 3, repeat: 3 });
      const raise = () => void online.list.set(1, { ...online.list.get(1)!, repeat: 6 });
      expect(await watchAgain(raise)).toEqual({ status: 'COMPLETED', progress: 3, repeat: 7 });
    });

    it('does not follow AniList without the history switch', async () => {
      profiles.updatePrefs('u1', { anilistHistory: false });
      online.list.set(1, { status: 'REPEATING', progress: 1 });
      expect((await open()).show.rewatch).toBeUndefined();
    });

    it('sends nothing without automatic updates, and does not come back after stopping', async () => {
      profiles.updatePrefs('u1', { anilistAutoSync: false });
      online.list.set(1, { status: 'REPEATING', progress: 1, repeat: 0 });
      expect((await open()).show.rewatch).toEqual({ seasons: [1] });
      await rewatches.stop(user, 'show');
      expect((await open()).show.rewatch).toBeUndefined();
      expect(online.saved).toEqual([]);
      // A new rewatch on AniList counts again
      online.list.set(1, { status: 'COMPLETED', progress: 3 });
      await open();
      online.list.set(1, { status: 'REPEATING', progress: 0 });
      expect((await open()).show.rewatch).toEqual({ seasons: [1] });
    });

    it('saves everything later when AniList was not reached', async () => {
      online.isDown = true;
      await rewatches.start(user, 'movie');
      await play('movie');
      expect(isRunning()).toBe(false);
      online.isDown = false;
      build();
      await open();
      expect(online.list.get(3)).toEqual({ status: 'COMPLETED', progress: 1, repeat: 1 });
      expect(store.get('u1').entries).toEqual({});
    });

    it('does not count twice when only the answer was lost', async () => {
      await rewatches.start(user, 'show', { seasons: [1] });
      online.loseAnswer = true;
      await play('s1e3');
      await rewatches.saveEpisode('u1', 'tmdb-tv-9:1', 1, 3).catch(() => undefined);
      online.loseAnswer = false;
      await rewatches.saveEpisode('u1', 'tmdb-tv-9:1', 1, 3);
      expect(online.list.get(1)).toEqual({ status: 'COMPLETED', progress: 3, repeat: 2 });
    });

    it('takes back a start whose answer was lost', async () => {
      online.loseAnswer = true;
      await rewatches.start(user, 'show', { seasons: [1] }).catch(() => undefined);
      online.loseAnswer = false;
      expect(online.list.get(1)?.status).toBe('REPEATING');
      build();
      await rewatches.stop(user, 'show');
      expect(online.list.get(1)).toEqual({ status: 'COMPLETED', progress: 3, repeat: 1 });
    });

    it('takes back a start that is still on its way when it is stopped', async () => {
      const send = online.fetch;
      let answer = () => {};
      const held = new Promise<void>((resolve) => (answer = resolve));
      vi.stubGlobal('fetch', async (url: unknown, init?: RequestInit) => {
        await held;
        return send(url, init);
      });
      const starting = rewatches.start(user, 'show', { seasons: [1] });
      await settle();
      const stopping = rewatches.stop(user, 'show');
      await settle();
      answer();
      await Promise.all([starting, stopping]);
      expect(online.list.get(1)).toEqual({ status: 'COMPLETED', progress: 3, repeat: 1 });
      expect(store.get('u1').entries).toEqual({});
    });

    it('keeps the progress on AniList of a season that goes on', async () => {
      await rewatches.start(user, 'show', { seasons: [1] });
      await finish('s1e1', 'tmdb-tv-9:1', 1, 1);
      await rewatches.start(user, 'show', { seasons: [2] });
      expect(store.get('u1').entries[1]).toMatchObject({ progress: 1, isStarted: true });
      expect(online.list.get(1)).toMatchObject({ status: 'REPEATING', progress: 1 });
      expect(online.list.get(2)?.status).toBe('REPEATING');
    });

    it('leaves an entry alone that was changed on AniList in the meantime', async () => {
      await rewatches.start(user, 'show', { seasons: [1] });
      online.list.set(1, { status: 'DROPPED', progress: 2 });
      await finish('s1e1', 'tmdb-tv-9:1', 1, 1);
      expect(online.list.get(1)).toEqual({ status: 'DROPPED', progress: 2 });
    });

    it('starts over here only when the title was not finished on AniList', async () => {
      online.list.set(1, { status: 'CURRENT', progress: 2 });
      await rewatches.start(user, 'show', { seasons: [1] });
      await finish('s1e1', 'tmdb-tv-9:1', 1, 1);
      expect(online.saved).toEqual([]);
      await finish('s1e2', 'tmdb-tv-9:1', 1, 2);
      await finish('s1e3', 'tmdb-tv-9:1', 1, 3);
      expect(online.list.get(1)).toMatchObject({ status: 'COMPLETED', progress: 3 });
      expect(online.list.get(1)?.repeat).toBeUndefined();
    });
  });

  describe('marking by hand', () => {
    const mark = (choice: MarkChoice, id = 'show') =>
      new WatchMarks({
        jellyfin: jellyfin as unknown as JellyfinClient,
        profiles,
        saves: createSaves(),
        history,
        rewatches,
      }).mark(user, id, choice);
    const ep = (season: number, number: number) => ({ season, number });
    const playedIds = () => [...jellyfin.data].filter(([, d]) => d.Played).map(([id]) => id);

    beforeEach(() => {
      for (const id of jellyfin.data.keys()) jellyfin.data.set(id, { Played: false });
      connect();
      online.list.clear();
    });

    it('marks single episodes, a season, everything and a movie', async () => {
      await mark({ watched: true, episodes: [ep(1, 1), ep(1, 2)] });
      expect(playedIds()).toEqual(['s1e1', 's1e2']);
      expect(online.list.get(1)).toMatchObject({ status: 'CURRENT', progress: 2 });

      await mark({ watched: true, season: 2 });
      expect(playedIds()).toEqual(['s1e1', 's1e2', 's2e1', 's2e2', 's2e3']);
      expect(online.list.get(2)).toMatchObject({ status: 'COMPLETED', progress: 3 });
      expect(online.list.get(1)?.progress).toBe(2);

      await mark({ watched: true });
      expect(online.list.get(1)).toMatchObject({ status: 'COMPLETED', progress: 3 });
      // Only what was still open is sent
      expect(online.saved).toHaveLength(3);

      await mark({ watched: true }, 'movie');
      expect(online.list.get(3)).toMatchObject({ status: 'COMPLETED', progress: 1 });
      expect(await mark({ watched: true, season: 7 })).toBeNull();
    });

    it('leaves specials alone unless they are chosen', async () => {
      jellyfin.data.set('s0e1', { Played: false });
      await mark({ watched: true });
      expect(playedIds()).not.toContain('s0e1');
      await mark({ watched: true, season: 0 });
      expect(playedIds()).toContain('s0e1');
    });

    it('stays not watched although the list knows better, and never takes it back there', async () => {
      online.list.set(1, { status: 'COMPLETED', progress: 3 });
      await open();
      expect(playedIds()).toEqual(['s1e1', 's1e2', 's1e3']);
      await mark({ watched: false, episodes: [ep(1, 3)] });
      jellyfin.data.set('s1e2', { Played: true, LastPlayedDate: new Date().toISOString() });
      await mark({ watched: false, episodes: [ep(1, 2)] });
      await open();
      expect(playedIds()).toEqual(['s1e1']);
      expect(online.list.get(1)?.progress).toBe(3);
      expect(online.saved).toEqual([]);
    });

    it('only moves the rewatch it belongs to', async () => {
      online.list.set(1, { status: 'COMPLETED', progress: 3, repeat: 0 });
      jellyfin.data.set('s1e1', { Played: true, LastPlayedDate: SEEN_AT });
      jellyfin.data.set('s1e2', { Played: true, LastPlayedDate: SEEN_AT });
      jellyfin.data.set('s1e3', { Played: true, LastPlayedDate: SEEN_AT });
      await rewatches.start(user, 'show', { seasons: [1] });
      await mark({ watched: true, episodes: [ep(1, 1)] });
      expect(online.list.get(1)).toMatchObject({ status: 'REPEATING', progress: 1 });
      expect((await open()).show).toMatchObject({ resumeSeason: 1, resumeEpisode: 2 });

      await mark({ watched: false, episodes: [ep(1, 1)] });
      expect((await open()).show).toMatchObject({ resumeSeason: 1, resumeEpisode: 1 });
      expect(playedIds()).toEqual(['s1e1', 's1e2', 's1e3']);

      await mark({ watched: true, season: 1 });
      await settle();
      expect(isRunning()).toBe(false);
      expect(online.list.get(1)).toMatchObject({ status: 'COMPLETED', repeat: 1 });
    });

    it('marks here also when AniList is down or not kept up to date', async () => {
      online.isDown = true;
      expect(await mark({ watched: true, season: 1 })).toEqual({ aniList: 'kept' });
      expect(playedIds()).toEqual(['s1e1', 's1e2', 's1e3']);
      expect(new WaitingSaveStore(dir).list()).toMatchObject([{ mediaId: 1, save: { episode: 3 } }]);
      profiles.updatePrefs('u1', { anilistAutoSync: false });
      expect(await mark({ watched: true, season: 2 })).toEqual({});
    });
  });

  describe('a season that is two cards', () => {
    /** The first three episodes are entry 1, the next three are entry 2. */
    const placeCards: PlaceCards = (item, episodes) =>
      item.Type === 'Movie'
        ? null
        : episodes.map((episode) =>
            episode.number < 4
              ? { entryId: 1, own: episode.number, episode }
              : { entryId: 2, own: episode.number - 3, episode }
          );
    const SEEN = { Played: true, LastPlayedDate: '2022-01-01T00:00:00Z' };
    const mark = (watched: boolean, numbers: number[]) =>
      new WatchMarks({
        jellyfin: jellyfin as unknown as JellyfinClient, profiles, saves: createSaves(), history, rewatches,
      }).mark(user, 'show', { watched, episodes: numbers.map((number) => ({ season: 1, number })) });
    const views = async () => {
      const episodes = await jellyfin.getSeriesEpisodes();
      return rewatches.view('u1', 'show', episodes);
    };

    beforeEach(() => {
      jellyfin.data.clear();
      for (let n = 1; n <= 6; n += 1) jellyfin.data.set(`s1e${n}`, { ...SEEN });
      jellyfin.data.set('movie', { ...SEEN });
      build(placeCards);
      connect();
      // What was found before there were cards says something else, and does not count
      profiles.setAniListMatch('u1', 'tmdb-tv-9:1', { localTitle: '', season: 1, confirmed: false, mediaId: 9 });
    });

    it('saves what is marked with the number of the entry', async () => {
      online.list.clear();
      for (const id of ['s1e4', 's1e5']) jellyfin.data.set(id, { Played: false });
      await mark(true, [4, 5]);
      expect(online.list.get(2)).toMatchObject({ status: 'CURRENT', progress: 2 });
      expect(online.list.size).toBe(1);
    });

    it('marks what the list says for each of them', async () => {
      for (let n = 1; n <= 6; n += 1) jellyfin.data.set(`s1e${n}`, { Played: false });
      online.list.set(1, { status: 'DROPPED', progress: 1 });
      online.list.set(2, { status: 'CURRENT', progress: 2 });
      await open();
      const played = [...jellyfin.data].filter(([id, data]) => data.Played && id !== 'movie').map(([id]) => id);
      expect(played).toEqual(['s1e1', 's1e4', 's1e5']);
    });

    it('follows what the user chose instead of the entry', async () => {
      online.list.clear();
      const chosen = { localTitle: '', season: 1, confirmed: true };
      profiles.setAniListMatch('u1', 'al-1:1', { ...chosen, mediaId: null });
      profiles.setAniListMatch('u1', 'al-2:1', { ...chosen, mediaId: 7 });
      for (const id of ['s1e1', 's1e4']) jellyfin.data.set(id, { Played: false });
      await mark(true, [1, 4]);
      expect([...online.list]).toMatchObject([[7, { progress: 1 }]]);
    });

    it('starts over with one card and leaves the other alone', async () => {
      expect(await rewatches.start(user, 'show', { entryId: 2 })).toBe(true);
      expect(online.list.get(2)).toMatchObject({ status: 'REPEATING', progress: 0 });
      expect(online.list.get(1)).toMatchObject({ status: 'COMPLETED', progress: 3 });
      const { items, rewatch } = await views();
      expect(items.map((item) => item.UserData?.Played)).toEqual([true, true, true, false, false, false]);
      expect(Object.keys(rewatch!.cards!)).toEqual(['2']);

      expect(await finish('s1e4', 'al-2:1', 2, 1)).toMatchObject({ progress: 1 });
      expect(online.list.get(2)).toMatchObject({ status: 'REPEATING', progress: 1 });
      await finish('s1e5', 'al-2:1', 2, 2);
      await finish('s1e6', 'al-2:1', 2, 3);
      expect(online.list.get(2)).toMatchObject({ status: 'COMPLETED', repeat: 2 });
      expect(isRunning()).toBe(false);
    });

    it('stops only the card it was asked for', async () => {
      await rewatches.start(user, 'show', { entryId: 1 });
      await rewatches.start(user, 'show', { entryId: 2 });
      await rewatches.stop(user, 'show', 1);
      expect(Object.keys(store.get('u1').running)).toEqual(['al-2']);
      expect(online.list.get(1)).toMatchObject({ status: 'COMPLETED', repeat: 1 });
      expect(await rewatches.start(user, 'show', { entryId: 8 })).toBe(false);
    });

    it('starts with Rewatching on AniList', async () => {
      await open();
      online.list.set(2, { status: 'REPEATING', progress: 1, repeat: 1 });
      await open();
      const { items } = await views();
      expect(items.map((item) => item.UserData?.Played)).toEqual([true, true, true, true, false, false]);
      expect(Object.keys(store.get('u1').running)).toEqual(['al-2']);
    });

    it('goes on with whole seasons that were started before there were cards', async () => {
      await rewatches.start(user, 'show', { seasons: [1] });
      await play('s1e1');
      await rewatches.stop(user, 'show', 1);
      expect(isRunning()).toBe(false);
    });
  });
});
