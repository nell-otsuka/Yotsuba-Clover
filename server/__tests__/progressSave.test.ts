import fs from 'node:fs';
import http from 'node:http';
import { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import cookieParser from 'cookie-parser';
import express from 'express';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createAuthMiddleware, SESSION_COOKIE } from '../middleware/auth.js';
import { createPlaybackRoutes, pickFirstPlayableEpisode } from '../routes/playbackRoutes.js';
import { JellyfinClient, JellyfinItemDto, WatchThresholds } from '../services/jellyfinClient.js';
import { ServiceKeyLoader } from '../services/serviceKeyLoader.js';
import { SessionStore } from '../store/sessionStore.js';
import { UserProfileStore } from '../store/userProfileStore.js';

const MIN = 600_000_000;

describe('saving the playback position', () => {
  let dir: string;
  let servers: http.Server[];
  let base: string;
  let cookie: string;
  let jellyfinStatus: number;
  let saved: JellyfinItemDto;
  let seriesEpisodes: JellyfinItemDto[];
  let thresholds: WatchThresholds;
  let fetchedItemIds: string[];
  let thresholdTokens: string[];
  let keyLoaderMock: { getKeys: () => { jellyfin: string }; ensureKeys: () => Promise<{ jellyfin: string }> } | undefined;

  beforeEach(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yotsuba-progress-'));
    const sessions = new SessionStore(dir);
    const profiles = new UserProfileStore(dir, { syncplayServer: '' });
    jellyfinStatus = 204;
    seriesEpisodes = [];
    fetchedItemIds = [];
    thresholdTokens = [];
    keyLoaderMock = undefined;
    thresholds = {
      minResumePct: 5,
      maxResumePct: 90,
      minResumeDurationSeconds: 180,
    };
    saved = {
      Id: 'movie',
      Name: 'Movie',
      UserData: { PlaybackPositionTicks: 30 * MIN, LastPlayedDate: '2026-12-04T00:00:00Z' },
    } as JellyfinItemDto;

    const upstream = http.createServer((_req, res) => {
      res.writeHead(jellyfinStatus).end();
    });
    await new Promise<void>((resolve) => upstream.listen(0, '127.0.0.1', resolve));
    const upstreamUrl = `http://127.0.0.1:${(upstream.address() as AddressInfo).port}`;

    const jellyfin = {
      getBaseUrl: () => upstreamUrl,
      authHeader: () => 'MediaBrowser Token="t"',
      getItem: async (_userId: string, _token: string, itemId: string) => {
        fetchedItemIds.push(itemId);
        if (itemId === 'series-1') {
          return { Id: 'series-1', Name: 'Series', Type: 'Series' } as JellyfinItemDto;
        }
        return seriesEpisodes.find((e) => e.Id === itemId) ?? saved;
      },
      getSeriesEpisodes: async () => seriesEpisodes,
      getPlaybackThresholds: async (token: string) => {
        thresholdTokens.push(token);
        return thresholds;
      },
    } as unknown as JellyfinClient;

    const proxyKeyLoader = {
      getKeys: () => keyLoaderMock?.getKeys() ?? { jellyfin: '' },
      ensureKeys: () => keyLoaderMock?.ensureKeys() ?? Promise.resolve({ jellyfin: '' }),
    } as unknown as ServiceKeyLoader;

    const app = express();
    app.use(cookieParser());
    app.use(express.json());
    app.use(
      '/api/playback',
      createPlaybackRoutes({
        jellyfin,
        sessions,
        keyLoader: proxyKeyLoader,
        requireAuth: createAuthMiddleware(sessions, profiles).requireAuth,
      }),
    );
    const yotsuba = http.createServer(app);
    await new Promise<void>((resolve) => yotsuba.listen(0, '127.0.0.1', resolve));
    base = `http://127.0.0.1:${(yotsuba.address() as AddressInfo).port}`;
    servers = [upstream, yotsuba];
    cookie = `${SESSION_COOKIE}=${
      sessions.create({ userId: 'u', username: 'u', isAdmin: false, jellyfinToken: 't' }).sessionId
    }`;
  });

  afterEach(async () => {
    for (const server of servers) {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    }
    fs.rmSync(dir, { recursive: true, force: true });
  });

  const save = (body: object) =>
    fetch(`${base}/api/playback/progress`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify(body),
    });

  it('answers with what Jellyfin saved when playback stops', async () => {
    const res = await save({ itemId: 'movie', positionSec: 1800, stopped: true });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      ok: true,
      saved: { id: 'jf-movie', resumeMinutes: 30, lastPlayedAt: '2026-12-04T00:00:00Z' },
    });
  });

  it('reports a failed save as an error', async () => {
    jellyfinStatus = 500;
    const res = await save({ itemId: 'movie', positionSec: 1800, stopped: true });
    expect(res.status).toBe(502);
  });

  it('passes Jellyfin watch thresholds when reading back saved watch state', async () => {
    thresholds = { minResumePct: 5, maxResumePct: 85, minResumeDurationSeconds: 180 };
    saved = {
      Id: 'movie',
      Name: 'Movie',
      RunTimeTicks: 100 * MIN,
      UserData: { PlaybackPositionTicks: 88 * MIN, LastPlayedDate: '2026-12-04T00:00:00Z' },
    } as JellyfinItemDto;

    const res = await save({ itemId: 'movie', positionSec: 88 * 60, stopped: true });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      ok: true,
      saved: { id: 'jf-movie', lastPlayedAt: '2026-12-04T00:00:00Z' },
    });
  });

  it('prefers regular season episodes over Season 0 specials when resolving a series ID', async () => {
    seriesEpisodes = [
      {
        Id: 'special-1',
        Name: 'OVA',
        ParentIndexNumber: 0,
        IndexNumber: 1,
        UserData: { Played: false },
      } as JellyfinItemDto,
      {
        Id: 's1-e1',
        Name: 'Episode 1',
        ParentIndexNumber: 1,
        IndexNumber: 1,
        UserData: { Played: true },
      } as JellyfinItemDto,
      {
        Id: 's1-e2',
        Name: 'Episode 2',
        ParentIndexNumber: 1,
        IndexNumber: 2,
        UserData: { Played: false },
      } as JellyfinItemDto,
    ];

    const res = await fetch(`${base}/api/playback/series-1/info`, {
      headers: { Cookie: cookie },
    });
    expect(res.status).toBe(200);
    const info = (await res.json()) as { itemId: string; title: string };
    expect(info.itemId).toBe('s1-e2');
    expect(fetchedItemIds).toEqual(['series-1', 's1-e2']);
  });

  it('adds trackKey cache-buster to vttUrl and sends Cache-Control: no-store on subtitle proxy', async () => {
    saved = {
      Id: 'movie-sub',
      Name: 'Movie',
      Type: 'Movie',
      MediaSources: [
        {
          Id: 'movie-sub',
          MediaStreams: [
            {
              Type: 'Subtitle',
              Index: 0,
              Language: 'eng',
              Codec: 'subrip',
              IsExternal: true,
              Path: '/data/media/dune.en.hi.srt',
            },
          ],
        },
      ],
    } as JellyfinItemDto;

    const infoRes = await fetch(`${base}/api/playback/movie-sub/info`, {
      headers: { Cookie: cookie },
    });
    expect(infoRes.status).toBe(200);
    const info = (await infoRes.json()) as { subtitleTracks: { vttUrl: string }[] };
    expect(info.subtitleTracks[0]?.vttUrl).toContain('?k=ext%3Adune.en.hi.srt');

    const proxyRes = await fetch(`${base}${info.subtitleTracks[0].vttUrl}`, {
      headers: { Cookie: cookie },
    });
    expect(proxyRes.status).toBe(200);
    expect(proxyRes.headers.get('cache-control')).toBe('no-store');
  });

  it('uses keyLoader jellyfin key for watch threshold lookup and ensures keys on cold cache', async () => {
    keyLoaderMock = {
      getKeys: () => ({ jellyfin: 'cached-jf-key' }),
      ensureKeys: async () => ({ jellyfin: 'ensured-jf-key' }),
    };
    const res1 = await save({ itemId: 'movie', positionSec: 1800, stopped: true });
    expect(res1.status).toBe(200);
    expect(thresholdTokens).toEqual(['cached-jf-key']);

    let ensured = false;
    keyLoaderMock = {
      getKeys: () => ({ jellyfin: '' }),
      ensureKeys: async () => {
        ensured = true;
        return { jellyfin: 'ensured-jf-key' };
      },
    };
    const res2 = await save({ itemId: 'movie', positionSec: 1800, stopped: true });
    expect(res2.status).toBe(200);
    expect(ensured).toBe(true);
    expect(thresholdTokens).toEqual(['cached-jf-key', 'ensured-jf-key']);
  });

  it('falls back to session token when keyLoader is absent or returns empty key', async () => {
    keyLoaderMock = {
      getKeys: () => ({ jellyfin: '' }),
      ensureKeys: async () => ({ jellyfin: '' }),
    };
    const res1 = await save({ itemId: 'movie', positionSec: 1800, stopped: true });
    expect(res1.status).toBe(200);
    expect(thresholdTokens).toEqual(['t']);

    const sessions2 = new SessionStore(dir);
    const profiles2 = new UserProfileStore(dir, { syncplayServer: '' });
    const cookie2 = `${SESSION_COOKIE}=${
      sessions2.create({ userId: 'u', username: 'u', isAdmin: false, jellyfinToken: 'session-tok' })
        .sessionId
    }`;
    const tokens2: string[] = [];
    const upstream2 = http.createServer((_req, res) => {
      res.writeHead(204).end();
    });
    await new Promise<void>((resolve) => upstream2.listen(0, '127.0.0.1', resolve));
    const upstreamUrl2 = `http://127.0.0.1:${(upstream2.address() as AddressInfo).port}`;
    const appNoKeyLoader = express();
    appNoKeyLoader.use(cookieParser());
    appNoKeyLoader.use(express.json());
    appNoKeyLoader.use(
      '/api/playback',
      createPlaybackRoutes({
        jellyfin: {
          getBaseUrl: () => upstreamUrl2,
          authHeader: () => 'MediaBrowser Token="session-tok"',
          getItem: async () => saved,
          getPlaybackThresholds: async (tok: string) => {
            tokens2.push(tok);
            return thresholds;
          },
        } as unknown as JellyfinClient,
        sessions: sessions2,
        requireAuth: createAuthMiddleware(sessions2, profiles2).requireAuth,
      })
    );
    const srv2 = http.createServer(appNoKeyLoader);
    await new Promise<void>((resolve) => srv2.listen(0, '127.0.0.1', resolve));
    servers.push(upstream2, srv2);
    const base2 = `http://127.0.0.1:${(srv2.address() as AddressInfo).port}`;
    const res2 = await fetch(`${base2}/api/playback/progress`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie2 },
      body: JSON.stringify({ itemId: 'movie', positionSec: 1800, stopped: true }),
    });
    expect(res2.status).toBe(200);
    expect(tokens2).toEqual(['session-tok']);
  });
});

describe('pickFirstPlayableEpisode', () => {
  it('prefers unwatched Season > 0, then Season > 0, before falling back to Season 0', () => {
    const special = {
      Id: 'sp1',
      ParentIndexNumber: 0,
      UserData: { Played: false },
    } as JellyfinItemDto;
    const ep1Watched = {
      Id: 'e1',
      ParentIndexNumber: 1,
      UserData: { Played: true },
    } as JellyfinItemDto;
    const ep2Unwatched = {
      Id: 'e2',
      ParentIndexNumber: 1,
      UserData: { Played: false },
    } as JellyfinItemDto;

    expect(pickFirstPlayableEpisode([special, ep1Watched, ep2Unwatched])?.Id).toBe('e2');
    expect(pickFirstPlayableEpisode([special, ep1Watched])?.Id).toBe('e1');
    expect(pickFirstPlayableEpisode([special])?.Id).toBe('sp1');
    expect(pickFirstPlayableEpisode([])).toBeUndefined();
  });
});
