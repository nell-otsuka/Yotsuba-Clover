import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AniListApiError } from '../services/anilistRequest.js';
import { WatchedSaves } from '../services/watchedSaves.js';
import { RewatchStore } from '../store/rewatchStore.js';
import { UserProfileStore } from '../store/userProfileStore.js';
import { WaitingSaveStore } from '../store/waitingSaveStore.js';

const MINUTE = 60_000;
const ep = (episode: number) => ({ episode, isMovie: false });

describe('WatchedSaves', () => {
  let dir: string;
  let profiles: UserProfileStore;
  let rewatches: RewatchStore;
  let saves: WatchedSaves;
  const history = { noteSaved: vi.fn() };
  const saveWatched = vi.fn();
  const down = () => new AniListApiError('AniList does not answer', 504);
  /** What a restarted server finds. */
  const waiting = () =>
    new WaitingSaveStore(dir).list().map(({ mediaId, save }) => [mediaId, save.episode]);
  const start = () =>
    new WatchedSaves({
      anilist: { saveWatched }, profiles, history, rewatches, store: new WaitingSaveStore(dir),
    });
  const connect = (username: string, token = 'tok') =>
    profiles.updatePrefs('u1', { anilistConnected: true, anilistToken: token, anilistUsername: username });

  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yotsuba-saves-'));
    profiles = new UserProfileStore(dir, { syncplayServer: '' });
    rewatches = new RewatchStore(dir);
    connect('mika');
    for (const mediaId of [1, 2]) {
      const match = { mediaId, localTitle: 'Paper Fox', season: mediaId, confirmed: true };
      profiles.setAniListMatch('u1', `tmdb-tv-9:${mediaId}`, match);
    }
    history.noteSaved.mockReset();
    saveWatched.mockReset().mockImplementation(async (_token, mediaId, { episode }) => ({
      mediaId, title: 'Paper Fox', progress: episode, status: 'CURRENT', changed: true,
    }));
    saves = start();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('keeps nothing when AniList answers', async () => {
    expect(await saves.save('u1', 1, ep(3))).toMatchObject({ progress: 3, changed: true });
    expect(waiting()).toEqual([]);
    expect(history.noteSaved).toHaveBeenCalledTimes(1);
  });

  it('sends the last episode later, and waits longer each time', async () => {
    saveWatched.mockRejectedValue(down());
    expect(await saves.save('u1', 1, ep(3))).toMatchObject({ isKept: true, changed: false });
    await saves.save('u1', 1, ep(4));
    await saves.save('u1', 1, ep(2));
    expect(waiting()).toEqual([[1, 4]]);
    saveWatched.mockClear();
    await vi.advanceTimersByTimeAsync(MINUTE);
    expect(saveWatched).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(MINUTE);
    expect(saveWatched).toHaveBeenCalledTimes(1);

    saveWatched.mockResolvedValue({ progress: 4, status: 'CURRENT', changed: true });
    await vi.advanceTimersByTimeAsync(MINUTE);
    expect(saveWatched).toHaveBeenLastCalledWith('tok', 1, ep(4));
    expect(waiting()).toEqual([]);
    expect(history.noteSaved).toHaveBeenCalledTimes(1);
  });

  it('loses nothing in a restart, not even in the middle of saving', async () => {
    saveWatched.mockReturnValueOnce(new Promise(() => {}));
    void saves.save('u1', 1, ep(5));
    expect(waiting()).toEqual([[1, 5]]);
    start();
    await vi.advanceTimersByTimeAsync(MINUTE);
    expect(waiting()).toEqual([]);
  });

  it('drops what AniList refuses, and says so', async () => {
    saveWatched.mockRejectedValue(new AniListApiError('Not Found', 404));
    await expect(saves.save('u1', 1, ep(3))).rejects.toThrow('Not Found');
    expect(waiting()).toEqual([]);
  });

  it('waits for the same account to be connected again', async () => {
    saveWatched.mockRejectedValueOnce(new AniListApiError('Invalid token', 401));
    await expect(saves.save('u1', 1, ep(3))).rejects.toMatchObject({ status: 401 });
    profiles.updatePrefs('u1', { anilistConnected: false, anilistToken: undefined, anilistUsername: undefined });
    await saves.sendWaiting();
    expect(waiting()).toEqual([[1, 3]]);
    connect('mika', 'new');
    await saves.sendWaiting();
    expect(saveWatched).toHaveBeenLastCalledWith('new', 1, ep(3));
    expect(waiting()).toEqual([]);
  });

  it('never sends to another account, another entry or into a rewatch', async () => {
    saveWatched.mockRejectedValue(down());
    await saves.save('u1', 1, ep(3));
    await saves.save('u1', 2, ep(2));
    saveWatched.mockClear();
    profiles.removeAniListMatch('u1', 'tmdb-tv-9:1');
    rewatches.update('u1', (all) => {
      all.entries[2] = { title: 'tmdb-tv-9', progress: 0 };
    });
    await saves.sendWaiting();
    expect(waiting()).toEqual([]);

    await saves.save('u1', 1, ep(3));
    saveWatched.mockClear();
    connect('someone');
    await saves.sendWaiting();
    expect(waiting()).toEqual([]);
    expect(saveWatched).not.toHaveBeenCalled();
  });

  it('goes on with the others when only one has a problem', async () => {
    saveWatched.mockRejectedValue(new AniListApiError('Server error', 500));
    await saves.save('u1', 1, ep(3));
    await saves.save('u1', 2, ep(2));
    saveWatched.mockImplementation(async (_token, mediaId) => {
      if (mediaId === 1) throw new AniListApiError('Server error', 500);
      return { progress: 2, status: 'CURRENT', changed: true };
    });
    await saves.sendWaiting();
    expect(waiting()).toEqual([[1, 3]]);
  });

  it('keeps an episode that was watched while the one before was on its way', async () => {
    let finish = (_result: unknown) => {};
    saveWatched.mockReturnValueOnce(new Promise((done) => (finish = done)));
    const first = saves.save('u1', 1, ep(3));
    saveWatched.mockRejectedValueOnce(down());
    await saves.save('u1', 1, ep(4));
    finish({ progress: 3, status: 'CURRENT', changed: true });
    await first;
    expect(waiting()).toEqual([[1, 4]]);
  });

  it('forgets the episodes of a deleted user', () => {
    const store = new WaitingSaveStore(dir);
    store.keep('U-1', 1, ep(3));
    store.delete('u1');
    expect(waiting()).toEqual([]);
  });

  it('still sends what was watched on a card, unless the user chose something else since', async () => {
    saveWatched.mockRejectedValue(down());
    await saves.save('u1', 50, { ...ep(2), card: 50 });
    await saves.save('u1', 60, { ...ep(4), card: 60 });
    profiles.setAniListMatch('u1', 'al-60:1', { mediaId: null, localTitle: '', season: 1, confirmed: true });
    saveWatched.mockReset().mockResolvedValue({ mediaId: 50, title: '', progress: 2, status: 'CURRENT', changed: true });
    await saves.sendWaiting();
    expect(saveWatched.mock.calls.map(([, mediaId]) => mediaId)).toEqual([50]);
    expect(waiting()).toEqual([]);
  });
});
