import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AniListHistory } from '../services/anilistHistory.js';
import { ListEntry } from '../services/anilistLibraryMatch.js';
import { JellyfinClient, JellyfinItemDto } from '../services/jellyfinClient.js';
import { loadLibraries } from '../services/libraryLoader.js';
import { AniListHistoryStore } from '../store/anilistHistoryStore.js';
import { UserProfileStore } from '../store/userProfileStore.js';

const user = { userId: 'u1', jellyfinToken: 't' };
const SEEN_AT = '2023-05-01T12:00:00.000Z';

const listed = (patch: Partial<ListEntry> = {}): ListEntry => ({
  id: 1,
  title: 'Paper Fox',
  names: ['paper fox'],
  status: 'CURRENT',
  progress: 2,
  episodes: 12,
  format: 'TV',
  year: 2021,
  startDate: '2021-01-08',
  seenAt: SEEN_AT,
  cover: null,
  neighbours: [],
  ...patch,
});

/** Keeps marks like Jellyfin does. */
class FakeJellyfin {
  readonly data = new Map<string, NonNullable<JellyfinItemDto['UserData']>>();
  episodes = ['e1', 'e2', 'e3'];
  readonly setPlayed = vi.fn(async (_u: string, _t: string, id: string, at: string | null) => {
    this.data.set(id, at ? { Played: true, LastPlayedDate: at } : { Played: false });
  });
  getUserViews = async () => [{ Id: 'l', Name: 'Anime', CollectionType: 'tvshows' }];
  getLibraryItems = async () => [
    {
      Id: 'show',
      Name: 'Paper Fox',
      Type: 'Series',
      ProductionYear: 2021,
      ProviderIds: { Tmdb: '9' },
    },
  ];
  getLibraryEpisodes = async () =>
    this.episodes.map((id) => ({
      Id: id,
      Name: id,
      Type: 'Episode',
      SeriesId: 'show',
      ParentIndexNumber: 1,
      IndexNumber: Number(id.match(/\d/)![0]),
      PremiereDate: `2021-01-${String(1 + 7 * Number(id.match(/\d/)![0])).padStart(2, '0')}T00:00:00Z`,
      UserData: { ...this.data.get(id) },
    }));
  played = () =>
    [...this.data]
      .filter(([, d]) => d.Played)
      .map(([id]) => id)
      .sort();
}

describe('AniList history', () => {
  let dir: string;
  let jellyfin: FakeJellyfin;
  let profiles: UserProfileStore;
  let store: AniListHistoryStore;
  let list: ListEntry[];
  let getList: ReturnType<typeof vi.fn<() => Promise<ListEntry[]>>>;
  let history: AniListHistory;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'anilist-history-'));
    jellyfin = new FakeJellyfin();
    profiles = new UserProfileStore(dir, { syncplayServer: '' });
    profiles.updatePrefs('u1', {
      anilistConnected: true,
      anilistToken: 'tok',
      anilistUsername: 'mika',
    });
    store = new AniListHistoryStore(dir);
    list = [listed()];
    getList = vi.fn(async () => structuredClone(list));
    history = new AniListHistory({
      anilist: { getList },
      jellyfin: jellyfin as unknown as JellyfinClient,
      profiles,
      store,
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  /** Opens the library like the app does, and waits until everything is saved. */
  const open = async () => {
    const libraries = await loadLibraries(jellyfin as unknown as JellyfinClient, user, {});
    const { shelved } = await history.fill(user, libraries);
    const shown = libraries[0].episodesBySeries.get('show')!;
    const seen = shown.filter((ep) => ep.UserData?.Played).map((ep) => ep.Id);
    await new Promise((done) => setTimeout(done, 5));
    return { seen, shelved };
  };
  /** The user picks an entry of which only the first episode was seen. */
  const chooseOther = () => {
    list = [listed(), listed({ id: 2, title: 'Other', names: ['other'], progress: 1 })];
    store.update('u1', { fetchedAt: '2020-01-01T00:00:00Z' });
    profiles.setAniListMatch('u1', 'tmdb-tv-9:1', {
      mediaId: 2,
      localTitle: 'Paper Fox',
      season: 1,
      confirmed: true,
    });
  };
  const listChanges = (patch: Partial<ListEntry>) => {
    list = [listed(patch)];
    store.update('u1', { fetchedAt: '2020-01-01T00:00:00Z' });
  };

  it('knows what was seen of episodes that are not installed', async () => {
    // Without the first episode in the library, only the whole season says what it is
    jellyfin.episodes = ['e3'];
    const known = [1, 2, 3, 4, 5].map((number) => ({
      season: 1,
      number,
      airDate: `2021-01-${String(1 + 7 * number).padStart(2, '0')}`,
    }));
    history = new AniListHistory({
      anilist: { getList },
      jellyfin: jellyfin as unknown as JellyfinClient,
      profiles,
      store,
      getKnownEpisodes: () => known,
    });
    list = [listed({ progress: 4 })];
    await history.turnOn(user);
    expect((await open()).seen).toEqual(['e3']);
    const seen = history.getSeenElsewhere('u1', 'tmdb-tv-9');
    expect([...seen!]).toEqual([1, 2, 4].map((number) => [`1:${number}`, SEEN_AT]));

    await history.turnOff(user, false);
    expect(history.getSeenElsewhere('u1', 'tmdb-tv-9')).toBeUndefined();
  });

  it('knows every status of a title, by link or by what the user chose', async () => {
    history = new AniListHistory({
      anilist: { getList },
      jellyfin: jellyfin as unknown as JellyfinClient,
      profiles,
      store,
      getListedIds: (key) => (key === 'tv:9' ? [1, 2, 7] : []),
    });
    list = [
      listed({ status: 'COMPLETED' }),
      listed({ id: 2, status: 'PLANNING' }),
      listed({ id: 3, status: 'PAUSED' }),
    ];
    profiles.setAniListMatch('u1', 'tmdb-movie-4:s1', { mediaId: 3 } as never);
    const find = await history.createStatusFinder('u1');
    expect(find('tv:9')).toEqual(['COMPLETED', 'PLANNING']);
    expect(find('movie:4')).toEqual(['PAUSED']);
    expect(find('tv:4')).toBeUndefined();
    expect(await history.listIds('u1', 'PLANNING')).toEqual([2]);

    profiles.updatePrefs('u1', { anilistToken: undefined });
    expect((await history.createStatusFinder('u1'))('tv:9')).toBeUndefined();
  });

  it('finds what was seen of a title that is not in the library', async () => {
    const title = {
      id: 'tmdb-tv-5',
      key: 'tmdb-tv-5',
      name: 'Paper Fox',
      year: 2021,
      isMovie: false,
      episodes: [1, 2, 3].map((number) => ({
        itemId: '',
        season: 1,
        number,
        lastNumber: number,
        airDate: `2021-01-${String(1 + 7 * number).padStart(2, '0')}`,
      })),
    };
    expect(history.findSeen('u1', title).size).toBe(0);
    await history.turnOn(user);
    expect([...history.findSeen('u1', title).keys()]).toEqual(['1:1', '1:2']);
    // Nothing is kept for titles that are only looked at
    expect(Object.keys(profiles.getAniListMatches('u1'))).toEqual(['tmdb-tv-9:1']);
  });

  it('changes nothing until it is turned on, and says what it would do', async () => {
    expect((await open()).seen).toEqual([]);
    expect(getList).not.toHaveBeenCalled();
    expect(await history.getOverview(user)).toEqual({
      isOn: false,
      marked: 0,
      waiting: { episodes: 2, titles: 1 },
      unsure: [],
    });
    expect(jellyfin.setPlayed).not.toHaveBeenCalled();
  });

  it('marks with the date from AniList, also an episode in progress', async () => {
    jellyfin.data.set('e2', { PlaybackPositionTicks: 5000 });
    await history.turnOn(user);
    expect(jellyfin.played()).toEqual(['e1', 'e2']);
    expect(jellyfin.data.get('e2')?.LastPlayedDate).toBe(SEEN_AT);
    expect(await history.getOverview(user)).toMatchObject({ isOn: true, marked: 2 });
  });

  it('shows a later download as seen the first time it appears', async () => {
    jellyfin.episodes = ['e1'];
    await history.turnOn(user);
    jellyfin.episodes = ['e1', 'e2', 'e3'];
    expect((await open()).seen).toEqual(['e1', 'e2']);
    expect(jellyfin.played()).toEqual(['e1', 'e2']);
  });

  it('leaves an episode alone that was unmarked afterwards', async () => {
    await history.turnOn(user);
    jellyfin.data.set('e1', { Played: false });
    expect((await open()).seen).toEqual(['e2']);
  });

  it('marks a title again that was deleted and downloaded again', async () => {
    await history.turnOn(user);
    jellyfin.episodes = ['e3'];
    await open();
    jellyfin.data.clear();
    jellyfin.episodes = ['e1', 'e2', 'e3'];
    expect((await open()).seen).toEqual(['e1', 'e2']);
  });

  it('never takes away what was seen here when the list is behind', async () => {
    jellyfin.data.set('e3', { Played: true, LastPlayedDate: '2024-01-01T00:00:00Z' });
    await history.turnOn(user);
    listChanges({ progress: 0, status: 'PLANNING' });
    expect((await open()).seen).toEqual(['e1', 'e2', 'e3']);
  });

  it('takes back its own marks only, and only when asked', async () => {
    jellyfin.data.set('e3', { Played: true, LastPlayedDate: '2024-01-01T00:00:00Z' });
    await history.turnOn(user);
    await history.turnOff(user, false);
    expect(jellyfin.played()).toEqual(['e1', 'e2', 'e3']);
    // Played here in the meantime, so it is no longer a mark from AniList
    jellyfin.data.set('e2', { Played: true, LastPlayedDate: '2025-01-01T00:00:00Z' });
    await history.turnOff(user, true);
    expect(jellyfin.played()).toEqual(['e2', 'e3']);
    expect((await history.getOverview(user)).marked).toBe(0);
  });

  it('corrects its marks when the user chooses another entry', async () => {
    await history.turnOn(user);
    chooseOther();
    expect((await open()).seen).toEqual(['e1']);
    expect(jellyfin.played()).toEqual(['e1']);
  });

  it('leaves an episode unseen that was marked so, also after another entry was chosen', async () => {
    await history.turnOn(user);
    const [show] = await jellyfin.getLibraryItems();
    const episodes = await jellyfin.getLibraryEpisodes();
    history.keepUnseen('u1', show, episodes, [episodes[0]]);
    jellyfin.data.set('e1', { Played: false });
    chooseOther();
    expect((await open()).seen).toEqual([]);
    expect((await open()).seen).toEqual([]);
    expect(jellyfin.played()).toEqual([]);
  });

  it('keeps paused titles out of Continue Watching until they are played here', async () => {
    list = [listed({ status: 'PAUSED' })];
    await history.turnOn(user);
    expect([...(await open()).shelved]).toEqual(['jf-show']);
    await new Promise((done) => setTimeout(done, 5));
    jellyfin.data.set('e3', {
      PlaybackPositionTicks: 5000,
      LastPlayedDate: new Date().toISOString(),
    });
    listChanges({ status: 'PAUSED', progress: 3 });
    expect((await open()).shelved.size).toBe(0);
  });

  it('follows what is paused by hand, also without using the history', async () => {
    await history.readList('u1');
    jellyfin.data.set('e3', { PlaybackPositionTicks: 5, LastPlayedDate: SEEN_AT });
    expect((await open()).shelved.size).toBe(0);
    history.noteSaved('u1', 1, { status: 'PAUSED', progress: 2 });
    const { shelved, seen } = await open();
    expect([...shelved]).toEqual(['jf-show']);
    expect(seen).toEqual([]);
    history.noteSaved('u1', 1, { status: 'CURRENT', progress: 2 });
    expect((await open()).shelved.size).toBe(0);
    // A title that is new on the list is in the copy at once
    const readBefore = getList.mock.calls.length;
    history.noteSaved('u1', 2, { status: 'CURRENT', progress: 1, listed: listed({ id: 2 }) });
    expect((await history.readList('u1')).map(({ id }) => id)).toEqual([1, 2]);
    expect(getList).toHaveBeenCalledTimes(readBefore);
    history.noteRemoved('u1', 2);
    history.noteRemoved('u1', 1);
    expect(store.get('u1').entries).toEqual([]);
  });

  it('keeps what was paused long ago and played here since', async () => {
    list = [listed({ status: 'PAUSED' })];
    jellyfin.data.set('e3', { LastPlayedDate: '2024-01-01T00:00:00Z' });
    await history.readList('u1');
    expect((await open()).shelved.size).toBe(0);
  });

  it('uses the last copy while AniList does not answer, without asking all the time', async () => {
    await history.turnOn(user);
    store.update('u1', { fetchedAt: '2020-01-01T00:00:00Z' });
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    getList.mockRejectedValue(new Error('down'));
    jellyfin.episodes = ['e1', 'e2b'];
    expect((await open()).seen).toEqual(['e1', 'e2b']);
    await open();
    expect(getList).toHaveBeenCalledTimes(2);
  });

  it('shows the library with the last copy when AniList hangs', async () => {
    await history.turnOn(user);
    store.update('u1', { fetchedAt: '2020-01-01T00:00:00Z' });
    getList.mockReturnValue(new Promise(() => undefined));
    jellyfin.episodes = ['e1', 'e2b'];
    const start = Date.now();
    expect((await open()).seen).toEqual(['e1', 'e2b']);
    expect(Date.now() - start).toBeLessThan(4000);
  });

  it('does not use the list of another account', async () => {
    await history.turnOn(user);
    profiles.updatePrefs('u1', { anilistToken: 'tok2', anilistUsername: 'noa' });
    history.forgetList('u1');
    list = [];
    jellyfin.episodes = ['e1', 'e2', 'e3'];
    jellyfin.data.clear();
    await open();
    expect(store.get('u1').entries).toEqual([]);
    expect(getList).toHaveBeenCalledTimes(2);
  });
});
