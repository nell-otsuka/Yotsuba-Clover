import fs from 'node:fs';
import http from 'node:http';
import { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import cookieParser from 'cookie-parser';
import express from 'express';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createAuthMiddleware, SESSION_COOKIE } from '../middleware/auth.js';
import { createPlaybackRoutes } from '../routes/playbackRoutes.js';
import { JellyfinClient, JellyfinItemDto } from '../services/jellyfinClient.js';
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

  beforeEach(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yotsuba-progress-'));
    const sessions = new SessionStore(dir);
    const profiles = new UserProfileStore(dir, { syncplayServer: '', syncplayRoom: '' });
    jellyfinStatus = 204;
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
      getItem: async () => saved,
      getSeriesEpisodes: async () => [],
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
});
