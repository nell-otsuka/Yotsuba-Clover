import fs from 'node:fs';
import http from 'node:http';
import { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import express, { RequestHandler } from 'express';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthenticatedRequest } from '../middleware/auth.js';
import { createAniListRoutes } from '../routes/anilistRoutes.js';
import { AniListApiError, AniListClient } from '../services/anilistClient.js';
import { AniListMedia } from '../services/anilistMatcher.js';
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
  const anilist = {
    searchAnime: vi.fn(async (): Promise<AniListMedia[]> => [madoka]),
    getEntryState: vi.fn(async (_t: string, id: number) => ({
      media: id === madoka.id ? madoka : spinoff,
      entry: { status: 'COMPLETED' as const, progress: 12 },
    })),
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
    const app = express();
    app.use(express.json());
    app.use(
      '/api/anilist',
      createAniListRoutes({
        anilist: anilist as unknown as AniListClient,
        profiles,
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
    expect((await post('/api/anilist/match', query)).body).toEqual({ state: 'ignored' });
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

  it('rejects bad keys and ids', async () => {
    expect((await post('/api/anilist/match', { ...query, key: '../x' })).status).toBe(400);
    expect((await post('/api/anilist/match', { ...query, mediaId: -3 }, 'PUT')).status).toBe(400);
    expect((await post('/api/anilist/scrobble', { key: 'x' })).status).toBe(400);
    expect((await post('/api/anilist/scrobble', { key: 'jf-1:1', episodeNumber: 0 })).status).toBe(400);
    expect((await post('/api/anilist/scrobble', { key: 'jf-1:1', episodeNumber: -2 })).status).toBe(400);
    expect((await post('/api/anilist/scrobble', { key: 'jf-1:1', episodeNumber: 1.5 })).status).toBe(400);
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

    const res = await post('/api/anilist/match', { ...query, season: 2 });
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
});
