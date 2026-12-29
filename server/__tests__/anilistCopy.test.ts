import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import express, { type RequestHandler } from 'express';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthenticatedRequest } from '../middleware/auth.js';
import { createAniListRoutes } from '../routes/anilistRoutes.js';
import { AniListClient } from '../services/anilistClient.js';
import { AniListFinder } from '../services/anilistFinder.js';
import { AniListHistory } from '../services/anilistHistory.js';
import type { AniListSignIn } from '../services/anilistSignIn.js';
import { JellyfinClient } from '../services/jellyfinClient.js';
import { Rewatches } from '../services/rewatches.js';
import { WatchedSaves } from '../services/watchedSaves.js';
import { WaitingSaveStore } from '../store/waitingSaveStore.js';
import { AniListHistoryStore } from '../store/anilistHistoryStore.js';
import { RewatchStore } from '../store/rewatchStore.js';
import { UserProfileStore } from '../store/userProfileStore.js';

const KEY = 'tmdb-tv-9:1';
const realFetch = globalThis.fetch;

/** Only AniList and Jellyfin are stand-ins here. Everything in between is what the app runs. */
describe('the copy of the AniList list', () => {
  let dir: string;
  let server: http.Server;
  let profiles: UserProfileStore;
  let copies: AniListHistoryStore;
  let rewatchStore: RewatchStore;
  let played: Map<string, string>;
  /** What AniList was asked: `list`, `entry` or `viewer`. */
  let asked: string[];
  let isSignedOut: boolean;

  const media = {
    id: 1,
    format: 'TV',
    episodes: 3,
    seasonYear: 2021,
    startDate: { year: 2021, month: 1, day: 1 },
    title: { romaji: 'Paper Fox', english: null, native: null },
    synonyms: [],
    coverImage: null,
    relations: { edges: [] },
  };
  const entry = { status: 'CURRENT', progress: 2 };

  const answerAniList = (query: string) => {
    if (isSignedOut) return Response.json({ errors: [{ message: 'Invalid token' }] }, { status: 401 });
    if (query.includes('MediaListCollection')) {
      asked.push('list');
      const listed = { mediaId: 1, ...entry, updatedAt: 1_620_000_000, completedAt: null, media };
      const lists = [{ entries: [listed] }];
      return Response.json({ data: { MediaListCollection: { hasNextChunk: false, lists } } });
    }
    if (query.includes('mediaListEntry')) {
      asked.push('entry');
      return Response.json({ data: { Media: { ...media, mediaListEntry: entry } } });
    }
    asked.push('viewer');
    return Response.json({ data: { Viewer: { id: 7, name: 'mika' } } });
  };

  const answerJellyfin = (url: URL, method = 'GET') => {
    const markedId = /\/PlayedItems\/(\w+)$/.exec(url.pathname)?.[1];
    if (markedId) {
      if (method === 'POST') played.set(markedId, url.searchParams.get('datePlayed')!);
      else played.delete(markedId);
      return Response.json({});
    }
    if (url.pathname.endsWith('/Views')) {
      return Response.json({ Items: [{ Id: 'l', Name: 'Anime', CollectionType: 'tvshows' }] });
    }
    if (url.searchParams.get('IncludeItemTypes') === 'Episode') {
      const Items = [1, 2, 3].map((number) => ({
        Id: `e${number}`,
        Name: `Episode ${number}`,
        Type: 'Episode',
        SeriesId: 'show',
        ParentIndexNumber: 1,
        IndexNumber: number,
        PremiereDate: `2021-01-0${number}T00:00:00Z`,
        UserData: { Played: played.has(`e${number}`), LastPlayedDate: played.get(`e${number}`) },
      }));
      return Response.json({ Items });
    }
    const show = { Id: 'show', Name: 'Paper Fox', Type: 'Series', ProductionYear: 2021 };
    return Response.json({ Items: [{ ...show, ProviderIds: { Tmdb: '9' } }] });
  };

  const send = async (url: string, method = 'GET', body?: unknown) => {
    const { port } = server.address() as AddressInfo;
    const res = await fetch(`http://127.0.0.1:${port}/api/anilist${url}`, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, body: (await res.json()) as Record<string, unknown> };
  };
  const match = (fromCopy: boolean, episode = 1) =>
    send('/match', 'POST', { key: KEY, title: 'Paper Fox', season: 1, episode, year: 2021, fromCopy });

  beforeEach(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yotsuba-anilist-copy-'));
    played = new Map();
    asked = [];
    isSignedOut = false;
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.stubGlobal('fetch', async (input: string, init?: RequestInit) => {
      const url = new URL(input);
      if (url.hostname === '127.0.0.1') return realFetch(input, init);
      if (url.hostname === 'jellyfin.test') return answerJellyfin(url, init?.method);
      return answerAniList((JSON.parse(String(init?.body)) as { query: string }).query);
    });

    profiles = new UserProfileStore(dir, { syncplayServer: '' });
    profiles.updatePrefs('u1', {
      anilistConnected: true,
      anilistToken: 'tok',
      anilistUsername: 'mika',
      anilistAutoSync: true,
    });
    profiles.setAniListMatch('u1', KEY, {
      mediaId: 1, localTitle: 'Paper Fox', season: 1, title: 'Paper Fox', confirmed: true,
    });
    const jellyfin = new JellyfinClient('http://jellyfin.test');
    const anilist = new AniListClient();
    copies = new AniListHistoryStore(dir);
    rewatchStore = new RewatchStore(dir);
    const history = new AniListHistory({ anilist, jellyfin, profiles, store: copies });
    const requireAuth: RequestHandler = (req, _res, next) => {
      const session = { userId: 'u1', jellyfinToken: 't' };
      (req as AuthenticatedRequest).session = session as AuthenticatedRequest['session'];
      next();
    };
    const app = express().use(express.json());
    app.use(
      '/api/anilist',
      createAniListRoutes({
        anilist,
        profiles,
        history,
        rewatches: new Rewatches({ jellyfin, anilist, profiles, history, store: rewatchStore }),
        saves: new WatchedSaves({
          anilist, profiles, history, store: new WaitingSaveStore(dir), rewatches: rewatchStore,
        }),
        sessions: { get: () => null },
        signIn: { isOn: () => false } as unknown as AniListSignIn,
        finder: new AniListFinder(anilist, { findPlaces: async () => [], findTitle: () => undefined }),
        requireAuth,
      })
    );
    server = app.listen(0, '127.0.0.1');
    await new Promise((done) => server.once('listening', done));
  });

  afterEach(async () => {
    server.closeAllConnections();
    await new Promise((done) => server.close(done));
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('answers pages from the copy, which is read once', async () => {
    for (let i = 0; i < 3; i += 1) {
      expect((await match(true)).body).toMatchObject({
        state: 'confirmed',
        partKey: KEY,
        media: { id: 1, episodes: 3 },
        entry,
      });
    }
    expect(asked).toEqual(['viewer', 'list']);
  });

  it('asks AniList itself for the player, and for an episode after the end of the entry', async () => {
    expect((await match(false, 3)).body).toMatchObject({
      entry,
      plan: { progress: 3, status: 'COMPLETED' },
    });
    expect(asked).toEqual(['entry']);
    await match(true, 4);
    expect(asked.slice(1, 4)).toEqual(['viewer', 'list', 'entry']);
  });

  it('shows what the history would mark, marks it, and takes it back', async () => {
    expect((await send('/history')).body).toEqual({
      isOn: false,
      marked: 0,
      waiting: { episodes: 2, titles: 1 },
      unsure: [],
    });
    expect(played.size).toBe(0);

    expect((await send('/history', 'PUT', { isOn: true })).status).toBe(200);
    expect([...played.keys()]).toEqual(['e1', 'e2']);
    expect((await send('/history')).body).toMatchObject({
      isOn: true,
      marked: 2,
      waiting: { episodes: 0, titles: 0 },
    });

    await send('/history', 'PUT', { isOn: false, takeBack: true });
    expect(played.size).toBe(0);
    expect((await send('/history', 'PUT', { isOn: 'yes' })).status).toBe(400);
  });

  it('disconnects like by hand when AniList signed the user out', async () => {
    await match(true);
    profiles.updatePrefs('u1', { anilistHistory: true });
    rewatchStore.update('u1', (all) => {
      all.entries[1] = { title: 'tmdb-tv-9', progress: 1, isWaiting: true };
    });
    isSignedOut = true;
    expect(await match(false)).toMatchObject({ status: 401, body: { tokenExpired: true } });

    const prefs = profiles.getPrefs('u1');
    expect(prefs).toMatchObject({ anilistConnected: false, anilistHistory: false });
    expect(prefs.anilistToken).toBeUndefined();
    expect(copies.get('u1').entries).toEqual([]);
    expect(rewatchStore.get('u1').entries).toEqual({});
    // The entry that was chosen for a title is still right after connecting again
    expect(profiles.getAniListMatches('u1')[KEY]?.mediaId).toBe(1);
  });
});
