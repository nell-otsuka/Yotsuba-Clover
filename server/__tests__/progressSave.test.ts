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

  beforeEach(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yotsuba-progress-'));
    const sessions = new SessionStore(dir);
    const profiles = new UserProfileStore(dir, { syncplayServer: '' });
    jellyfinStatus = 204;
    seriesEpisodes = [];
    fetchedItemIds = [];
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
      getPlaybackThresholds: async () => thresholds,
    } as unknown as JellyfinClient;

    const app = express();
    app.use(cookieParser());
    app.use(express.json());
    app.use(
      '/api/playback',
      createPlaybackRoutes({
        jellyfin,
        sessions,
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
