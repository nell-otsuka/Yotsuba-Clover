import fs from 'node:fs';
import http from 'node:http';
import { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import express, { RequestHandler } from 'express';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthenticatedRequest } from '../middleware/auth.js';
import { createAniListRoutes } from '../routes/anilistRoutes.js';
import { AniListClient } from '../services/anilistClient.js';
import { AniListApiError } from '../services/anilistRequest.js';
import { AniListFinder } from '../services/anilistFinder.js';
import { AniListSignIn } from '../services/anilistSignIn.js';
import { AniListHistory } from '../services/anilistHistory.js';
import { Rewatches } from '../services/rewatches.js';
import { WatchedSaves } from '../services/watchedSaves.js';
import { RewatchStore } from '../store/rewatchStore.js';
import { WaitingSaveStore } from '../store/waitingSaveStore.js';
import { AniListMedia } from '../services/anilistMatcher.js';
import { ListedEntry } from '../services/animeIds.js';
import { UserProfileStore } from '../store/userProfileStore.js';

const madoka: AniListMedia = {
  id: 9756,
  format: 'TV',
  episodes: 12,
  year: 2011,
  title: { english: 'Puella Magi Madoka Magica' },
};
const spinoff: AniListMedia = {
  id: 1,
  format: 'TV',
  episodes: 10,
  year: 2020,
  title: { english: 'Magia Record: Puella Magi Madoka Magica Side Story' },
};

describe('AniList routes', () => {
  let dir: string;
  let server: http.Server;
  let base: string;
  let profiles: UserProfileStore;
  let waiting: WaitingSaveStore;
  const anilist = {
    searchAnime: vi.fn(async (): Promise<AniListMedia[]> => [madoka]),
    getMedia: vi.fn(async (): Promise<AniListMedia[]> => []),
    getSequel: vi.fn(async () => ({
      media: { ...spinoff, year: 2011, episodes: 12 },
      entry: null,
    })),
    getEntryState: vi.fn(async (_t: string, id: number) => ({
      media: id === madoka.id ? madoka : spinoff,
      entry: { status: 'COMPLETED' as const, progress: 12 },
    })),
    saveEdit: vi.fn(async (_t: string, mediaId: number, edit: object) => ({
      ...{ mediaId, title: 'x', changed: true },
      ...edit,
    })),
    removeEntry: vi.fn(async (_t: string, _id: number) => undefined),
    saveWatched: vi.fn(async () => ({
      mediaId: 9756,
      title: 'x',
      progress: 3,
      status: 'CURRENT' as const,
      changed: true,
    })),
  };

  const post = (url: string, body: unknown, method = 'POST') =>
    fetch(`${base}${url}`, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }).then(async (r) => ({ status: r.status, body: (await r.json()) as Record<string, unknown> }));

  const ids = {
    findPlaces: vi.fn(async (): Promise<ListedEntry[]> => []),
    findTitle: () => undefined,
  };

  const change = vi.fn((_u: unknown, _m: number[], _i: string | undefined, save: () => unknown) => save());

  const query = {
    key: 'jf-1:1',
    title: 'Puella Magi Madoka Magica',
    year: 2011,
    isMovie: false,
    season: 1,
    episode: 2,
  };

  beforeEach(async () => {
    vi.clearAllMocks();
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yotsuba-anilist-'));
    profiles = new UserProfileStore(dir, { syncplayServer: 's:1' });
    profiles.updatePrefs('u1', {
      anilistConnected: true,
      anilistToken: 'tok',
      anilistAutoSync: true,
    });
    const requireAuth: RequestHandler = (req, _res, next) => {
      (req as AuthenticatedRequest).session = { userId: 'u1' } as AuthenticatedRequest['session'];
      next();
    };
    waiting = new WaitingSaveStore(dir);
    const history = { noteSaved: () => {}, noteRemoved: () => {}, forgetList: () => {} } as unknown as AniListHistory;
    const app = express();
    app.use(express.json());
    app.use(
      '/api/anilist',
      createAniListRoutes({
        anilist: anilist as unknown as AniListClient,
        profiles,
        history,
        saves: new WatchedSaves({
          anilist: anilist as unknown as AniListClient,
          profiles,
          history,
          store: waiting,
          rewatches: new RewatchStore(dir),
        }),
        rewatches: { change, saveEpisode: async () => null, isNews: () => false, forgetEntries: () => {} } as unknown as Rewatches,
        sessions: { get: () => null },
        signIn: { isOn: () => false } as unknown as AniListSignIn,
        finder: new AniListFinder(anilist as unknown as AniListClient, ids),
        requireAuth,
      }),
    );
    server = app.listen(0);
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterEach(() => {
    server.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('saves every part of a season at once', async () => {
    const parts = [madoka, { ...spinoff, year: 2011 }].map((media, i) => ({
      ...media,
      episodes: 12,
      startDate: ['2011-01-07', '2011-04-01'][i],
    }));
    ids.findPlaces.mockResolvedValueOnce(parts.map(({ id }) => ({ id, places: [] })));
    anilist.getMedia.mockResolvedValueOnce(parts);
    const episodes = [
      { number: 1, airDate: '2011-01-07' },
      { number: 13, airDate: '2011-04-01' },
    ];
    const key = 'tmdb-tv-5:1';
    const res = await post('/api/anilist/match', { ...query, key, episode: 13, episodes });
    expect(res.body).toMatchObject({
      state: 'auto',
      // Two entries there, one season here
      partKey: key,
      media: { id: madoka.id, episodes: 22 },
      entry: { status: 'COMPLETED', progress: 24 },
    });
    expect(Object.keys(profiles.getAniListMatches('u1'))).toEqual([key, `${key}@13`]);
    expect(anilist.searchAnime).not.toHaveBeenCalled();
  });

  it('changes and removes a season in two parts as one entry', async () => {
    const key = 'tmdb-tv-5:1';
    const saved = { localTitle: 'x', season: 1, confirmed: false };
    profiles.setAniListMatch('u1', key, { ...saved, mediaId: 9756, title: 'Madoka' });
    profiles.setAniListMatch('u1', `${key}@13`, { ...saved, mediaId: 1, startsAt: 13 });
    const edit = { status: 'CURRENT', progress: 15, repeat: 0, score: 8, key };
    const res = await post('/api/anilist/entries/9756', edit, 'PUT');
    expect(res.body).toEqual({
      entry: { status: 'CURRENT', progress: 15, repeat: 0, score: 8 },
    });
    expect(anilist.saveEdit.mock.calls.map(([, id, next]) => [id, next])).toEqual([
      [9756, { status: 'COMPLETED', progress: 12, repeat: 0, score: 8 }],
      [1, { status: 'CURRENT', progress: 3, repeat: 0, score: 8 }],
    ]);
    const watched = await post('/api/anilist/scrobble', { key, episodeNumber: 15 });
    expect(watched.body).toMatchObject({ result: { title: 'Madoka', progress: 15 } });

    await post(`/api/anilist/entries/9756?key=${key}`, undefined, 'DELETE');
    expect(anilist.removeEntry.mock.calls).toEqual([
      ['tok', 9756],
      ['tok', 1],
    ]);
    // Another choice replaces all of it
    await post('/api/anilist/match', { ...query, key, mediaId: null }, 'PUT');
    expect(Object.keys(profiles.getAniListMatches('u1'))).toEqual([key]);
  });

  it('changes an entry by hand, but only one of a title here', async () => {
    const edit = { status: 'PAUSED', progress: 4, repeat: 2, score: 7.5, itemId: 'jf-abc' };
    const put = (body: unknown) => post('/api/anilist/entries/9756', body, 'PUT');
    expect((await put(edit)).status).toBe(404);
    const saved = { mediaId: 9756, localTitle: 'x', season: 1, confirmed: true };
    profiles.setAniListMatch('u1', 'jf-1:1', saved);
    expect((await put(edit)).body).toEqual({
      entry: { status: 'PAUSED', progress: 4, repeat: 2, score: 7.5 },
    });
    expect(change.mock.calls[0][2]).toBe('abc');
    for (const wrong of [{ status: 'SEEN' }, { progress: -1 }, { repeat: -1 }, { score: 101 }]) {
      expect((await put({ ...edit, ...wrong })).status).toBe(400);
    }
    expect(anilist.saveEdit).toHaveBeenCalledTimes(1);
    const removed = await post('/api/anilist/entries/9756', undefined, 'DELETE');
    expect(removed.body).toEqual({ entry: null });
    expect(anilist.removeEntry).toHaveBeenCalledWith('tok', 9756);
  });

  it('never writes for a title without a saved match', async () => {
    const res = await post('/api/anilist/scrobble', { key: 'jf-1:1', episodeNumber: 3 });
    expect(res.body).toEqual({ skipped: true });
    expect(anilist.saveWatched).not.toHaveBeenCalled();
  });

  it('saves a sure match and then syncs it', async () => {
    const res = await post('/api/anilist/match', query);
    expect(res.body).toMatchObject({ state: 'auto', plan: null, entry: { status: 'COMPLETED' } });
    expect(profiles.getAniListMatches('u1')['jf-1:1']).toMatchObject({
      mediaId: 9756,
      confirmed: false,
    });

    await post('/api/anilist/scrobble', { key: 'jf-1:1', episodeNumber: 3 });
    expect(anilist.saveWatched).toHaveBeenCalledWith('tok', 9756, { episode: 3, isMovie: false });
  });

  it('keeps an episode while AniList is busy, until the entry is set by hand', async () => {
    await post('/api/anilist/match', query);
    anilist.saveWatched.mockRejectedValueOnce(new AniListApiError('AniList is busy', 429));
    const res = await post('/api/anilist/scrobble', { key: 'jf-1:1', episodeNumber: 3 });
    expect(res).toMatchObject({
      status: 200,
      body: { result: { title: 'Puella Magi Madoka Magica', progress: 3, isKept: true } },
    });
    expect(waiting.list()).toHaveLength(1);
    const edit = { status: 'PAUSED', progress: 1, repeat: 0, score: 0 };
    await post('/api/anilist/entries/9756', edit, 'PUT');
    expect(waiting.list()).toEqual([]);
  });

  it('does not save an unsure match, so nothing syncs until the user picks one', async () => {
    anilist.searchAnime.mockResolvedValueOnce([spinoff]);
    const res = await post('/api/anilist/match', query);
    expect(res.body).toMatchObject({ state: 'unsure', media: { id: 1 } });
    expect(profiles.getAniListMatches('u1')).toEqual({});

    await post('/api/anilist/scrobble', { key: 'jf-1:1', episodeNumber: 3 });
    expect(anilist.saveWatched).not.toHaveBeenCalled();

    await post('/api/anilist/match', { ...query, mediaId: 9756 }, 'PUT');
    expect(profiles.getAniListMatches('u1')['jf-1:1']).toMatchObject({
      mediaId: 9756,
      confirmed: true,
    });
  });

  it('stops syncing a title the user chose not to sync', async () => {
    await post('/api/anilist/match', { ...query, mediaId: null }, 'PUT');
    expect((await post('/api/anilist/match', query)).body).toEqual({
      state: 'ignored',
      partKey: 'jf-1:1',
    });
    await post('/api/anilist/scrobble', { key: 'jf-1:1', episodeNumber: 3 });
    expect(anilist.saveWatched).not.toHaveBeenCalled();
    expect(anilist.searchAnime).not.toHaveBeenCalled();
  });

  it('removes a saved match', async () => {
    await post('/api/anilist/match', query);
    await fetch(`${base}/api/anilist/matches/${encodeURIComponent('jf-1:1')}`, {
      method: 'DELETE',
    });
    expect(profiles.getAniListMatches('u1')).toEqual({});
  });

  it('rejects bad keys, non-string tokens, and invalid ids', async () => {
    expect((await post('/api/anilist/connect', { token: 123 })).status).toBe(400);
    expect((await post('/api/anilist/connect', { token: ['tok'] })).status).toBe(400);
    expect((await post('/api/anilist/connect', { token: { value: 'tok' } })).status).toBe(400);
    expect((await post('/api/anilist/match', { ...query, key: '../x' })).status).toBe(400);
    expect((await post('/api/anilist/match', { ...query, mediaId: -3 }, 'PUT')).status).toBe(400);
    expect((await post('/api/anilist/scrobble', { key: 'x' })).status).toBe(400);
    expect((await post('/api/anilist/scrobble', { key: 123, episodeNumber: 1 })).status).toBe(400);
    expect((await post('/api/anilist/scrobble', { key: 'jf-1:1', episodeNumber: 0 })).status).toBe(400);
    expect((await post('/api/anilist/scrobble', { key: 'jf-1:1', episodeNumber: -2 })).status).toBe(400);
    expect((await post('/api/anilist/scrobble', { key: 'jf-1:1', episodeNumber: 1.5 })).status).toBe(400);
  });

  it('goes on in the next entry when a season is split on AniList', async () => {
    await post('/api/anilist/match', query);
    const late = { ...query, episode: 14 };

    // Nothing is written until the second entry is confirmed
    const res = await post('/api/anilist/match', late);
    expect(res.body).toMatchObject({
      state: 'unsure',
      partKey: 'jf-1:1@13',
      media: { id: 1 },
      plan: { progress: 2 },
    });
    await post('/api/anilist/match', { ...late, mediaId: 1, partKey: 'jf-1:1@13' }, 'PUT');
    await post('/api/anilist/scrobble', { key: 'jf-1:1', episodeNumber: 14 });
    expect(anilist.saveWatched).toHaveBeenLastCalledWith('tok', 1, { episode: 2, isMovie: false });
    await post('/api/anilist/scrobble', { key: 'jf-1:1', episodeNumber: 12 });
    expect(anilist.saveWatched).toHaveBeenLastCalledWith('tok', 9756, {
      episode: 12,
      isMovie: false,
    });
  });

  it('counts from the first episode of a season that keeps the numbers of the one before', async () => {
    await post('/api/anilist/match', { ...query, episode: 14, firstEpisode: 13 });
    await post('/api/anilist/scrobble', { key: 'jf-1:1', episodeNumber: 14 });
    expect(anilist.saveWatched).toHaveBeenLastCalledWith('tok', 9756, {
      episode: 2,
      isMovie: false,
    });
  });

  it('falls back to plain-title search when "<title> season N" returns no matches', async () => {
    const s2: AniListMedia = {
      id: 2222,
      format: 'TV',
      episodes: 12,
      year: 2024,
      title: { english: 'Madoka Sequel' },
    };
    anilist.searchAnime.mockResolvedValueOnce([]).mockResolvedValueOnce([s2]);
    anilist.getEntryState.mockResolvedValueOnce({
      media: s2,
      entry: { status: 'COMPLETED' as const, progress: 12 },
    });

    const res = await post('/api/anilist/match', { ...query, year: 2024, season: 2 });
    expect(anilist.searchAnime).toHaveBeenNthCalledWith(1, 'tok', 'Puella Magi Madoka Magica season 2');
    expect(anilist.searchAnime).toHaveBeenNthCalledWith(2, 'tok', 'Puella Magi Madoka Magica');
    expect(res.body).toMatchObject({ state: 'unsure', media: { id: 2222 } });
  });

  it('reads legacy Jellyfin UUID matches when querying with a stable TMDB key', async () => {
    profiles.setAniListMatch('u1', 'jf-legacy-uuid:1', {
      mediaId: 9756,
      localTitle: 'Puella Magi Madoka Magica',
      season: 1,
      confirmed: true,
    });

    const res = await post('/api/anilist/match', {
      ...query,
      key: 'tmdb-tv-9999:1',
      legacyKey: 'jf-legacy-uuid:1',
    });
    expect(res.body).toMatchObject({ state: 'confirmed', media: { id: 9756 } });
    expect(anilist.searchAnime).not.toHaveBeenCalled();

    const scrobble = await post('/api/anilist/scrobble', {
      key: 'tmdb-tv-9999:1',
      legacyKey: 'jf-legacy-uuid:1',
      episodeNumber: 4,
    });
    expect(scrobble.status).toBe(200);
    expect(anilist.saveWatched).toHaveBeenCalledWith('tok', 9756, { episode: 4, isMovie: false });
  });

  it('disconnects AniList and returns 401 on token expiry errors', async () => {
    anilist.searchAnime.mockRejectedValueOnce(new AniListApiError('Invalid token', 401));

    const res = await post('/api/anilist/match', query);
    expect(res.status).toBe(401);
    expect(res.body).toMatchObject({ tokenExpired: true });
    expect(profiles.getPrefs('u1').anilistConnected).toBe(false);
    expect(profiles.getPrefs('u1').anilistToken).toBeUndefined();
  });

  it('keeps a connection that was made while the old one was refused', async () => {
    anilist.searchAnime.mockImplementationOnce(async () => {
      profiles.updatePrefs('u1', { anilistToken: 'newer' });
      throw new AniListApiError('Invalid token', 401);
    });
    const res = await post('/api/anilist/match', query);
    expect(res.status).toBe(409);
    expect(profiles.getPrefs('u1')).toMatchObject({ anilistConnected: true, anilistToken: 'newer' });
  });

  describe('specials', () => {
    const ova: AniListMedia = {
      id: 77,
      format: 'OVA',
      episodes: 2,
      year: 2014,
      startDate: '2014-12-09',
      endDate: '2015-04-09',
      title: { english: 'Harbour Lights: Lost Letters' },
    };
    const special = {
      ...query,
      key: 'tmdb-tv-5:0',
      title: 'Harbour Lights',
      year: 2015,
      season: 0,
      episode: 8,
      specials: [
        { number: 3, airDate: '2013-12-09' },
        { number: 7, airDate: '2014-12-09' },
        { number: 8, airDate: '2015-04-09' },
      ],
    };

    beforeEach(() => {
      anilist.searchAnime.mockResolvedValue([ova]);
      anilist.getEntryState.mockResolvedValue({ media: ova, entry: null } as never);
    });

    it('are matched one by one, by the days they aired', async () => {
      const { body } = await post('/api/anilist/match', special);
      expect(body).toMatchObject({
        state: 'auto',
        partKey: 'tmdb-tv-5:0@8',
        plan: { progress: 2, status: 'COMPLETED' },
      });
      await post('/api/anilist/scrobble', { key: special.key, episodeNumber: 8, isMovie: false });
      expect(anilist.saveWatched).toHaveBeenCalledWith('tok', 77, { episode: 2, isMovie: false });
      anilist.saveWatched.mockClear();
      await post('/api/anilist/scrobble', { key: special.key, episodeNumber: 3, isMovie: false });
      expect(anilist.saveWatched).not.toHaveBeenCalled();
    });

    it('ask first when the name is another one', async () => {
      anilist.searchAnime.mockResolvedValue([{ ...ova, title: { english: 'Something Else' } }]);
      const { body } = await post('/api/anilist/match', special);
      expect(body.state).toBe('unsure');
      expect(profiles.getAniListMatches('u1')).toEqual({});
    });

    it('take the entry the user picks, also when the days say nothing', async () => {
      const body = { ...special, episode: 3, mediaId: 77 };
      expect((await post('/api/anilist/match', body, 'PUT')).status).toBe(200);
      expect(Object.keys(profiles.getAniListMatches('u1'))).toEqual(['tmdb-tv-5:0@3']);
      await post('/api/anilist/scrobble', { key: special.key, episodeNumber: 3, isMovie: false });
      expect(anilist.saveWatched).toHaveBeenCalledWith('tok', 77, { episode: 1, isMovie: false });
    });
  });

  describe('the card of an entry', () => {
    const card = { ...query, key: `al-${spinoff.id}:1`, title: 'Paper Fox', episode: 11 };

    beforeEach(() => {
      anilist.getEntryState.mockImplementation(async (_t: string, id: number) => ({
        media: id === madoka.id ? madoka : spinoff,
        entry: { status: 'COMPLETED' as const, progress: 12 },
      }));
    });

    it('is that entry, whatever it is called and without anything after it', async () => {
      const { body } = await post('/api/anilist/match', card);
      expect(body).toMatchObject({ state: 'auto', partKey: card.key, media: { id: spinoff.id } });
      expect(anilist.searchAnime).not.toHaveBeenCalled();
      expect(anilist.getSequel).not.toHaveBeenCalled();
      expect(profiles.getAniListMatches('u1')).toEqual({});
    });

    it('is saved, changed and taken off the list without a saved match', async () => {
      await post('/api/anilist/scrobble', { key: card.key, episodeNumber: 3, isMovie: false });
      expect(anilist.saveWatched).toHaveBeenCalledWith('tok', spinoff.id, { episode: 3, isMovie: false });
      const edit = { key: card.key, status: 'PAUSED', progress: 3, repeat: 0, score: 0 };
      expect((await post(`/api/anilist/entries/${spinoff.id}`, edit, 'PUT')).status).toBe(200);
      expect((await post(`/api/anilist/entries/${madoka.id}`, edit, 'PUT')).status).toBe(404);
    });

    it('takes another entry or none, until the choice is dropped', async () => {
      await post('/api/anilist/match', { ...card, partKey: card.key, mediaId: madoka.id }, 'PUT');
      expect((await post('/api/anilist/match', card)).body).toMatchObject({ state: 'confirmed', media: { id: madoka.id } });
      await post('/api/anilist/match', { ...card, partKey: card.key, mediaId: null }, 'PUT');
      expect((await post('/api/anilist/match', card)).body.state).toBe('ignored');
      await fetch(`${base}/api/anilist/matches/${encodeURIComponent(card.key)}`, { method: 'DELETE' });
      expect((await post('/api/anilist/match', card)).body).toMatchObject({ media: { id: spinoff.id } });
    });
  });
});
