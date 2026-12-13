import fs from 'node:fs';
import http from 'node:http';
import { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import cookieParser from 'cookie-parser';
import express from 'express';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAuthMiddleware, SESSION_COOKIE } from '../middleware/auth.js';
import { createPlaybackRoutes } from '../routes/playbackRoutes.js';
import { JellyfinClient } from '../services/jellyfinClient.js';
import { StreamTicketStore } from '../services/streamTickets.js';
import { SessionStore } from '../store/sessionStore.js';
import { UserProfileStore } from '../store/userProfileStore.js';

const VIDEO = 'abcdefghij';

function listen(handler: http.RequestListener): Promise<{ server: http.Server; url: string }> {
  return new Promise((resolve) => {
    const server = http.createServer(handler).listen(0, '127.0.0.1', () => {
      resolve({ server, url: `http://127.0.0.1:${(server.address() as AddressInfo).port}` });
    });
  });
}

describe('external player streams', () => {
  let dir: string;
  let sessions: SessionStore;
  let servers: http.Server[];
  let base: string;
  let upstreamUrls: string[];

  beforeEach(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yotsuba-clover-'));
    sessions = new SessionStore(dir);
    const profiles = new UserProfileStore(dir, { syncplayServer: '', syncplayRoom: '' });
    upstreamUrls = [];

    const jellyfin = await listen((req, res) => {
      upstreamUrls.push(req.url || '');
      const range = /bytes=(\d+)-/.exec(req.headers.range || '');
      const body = VIDEO.slice(range ? Number(range[1]) : 0);
      res.writeHead(range ? 206 : 200, {
        'Content-Type': 'video/x-matroska',
        'Content-Length': body.length,
        'Accept-Ranges': 'bytes',
      });
      res.end(body);
    });
    const app = express();
    app.use(cookieParser());
    app.use(
      '/api/playback',
      createPlaybackRoutes({
        jellyfin: { getBaseUrl: () => jellyfin.url } as unknown as JellyfinClient,
        sessions,
        requireAuth: createAuthMiddleware(sessions, profiles).requireAuth,
      })
    );
    const yotsuba = await listen(app);
    base = yotsuba.url;
    servers = [jellyfin.server, yotsuba.server];
  });

  afterEach(async () => {
    for (const server of servers) {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    }
    fs.rmSync(dir, { recursive: true, force: true });
  });

  const signIn = () =>
    sessions.create({
      userId: 'watcher',
      username: 'watcher',
      isAdmin: false,
      jellyfinToken: 'secret-token',
    }).sessionId;

  const getLink = async (sessionId: string) => {
    const res = await fetch(`${base}/api/playback/m1/native-source`, {
      headers: { Cookie: `${SESSION_COOKIE}=${sessionId}` },
    });
    expect(res.status).toBe(200);
    return ((await res.json()) as { streamPath: string }).streamPath;
  };

  it('gives a Watcher a link that plays without a cookie and hides the Jellyfin token', async () => {
    const link = await getLink(signIn());
    expect(link).toMatch(/^\/api\/playback\/native-stream\/[0-9a-f]{64}$/);

    const res = await fetch(`${base}${link}`);
    expect(res.status).toBe(200);
    expect(await res.text()).toBe(VIDEO);
    expect(upstreamUrls[0]).toContain('/Videos/m1/stream?');
    expect(upstreamUrls[0]).toContain('api_key=secret-token');
  });

  it('supports seeking', async () => {
    const link = await getLink(signIn());
    const res = await fetch(`${base}${link}`, { headers: { Range: 'bytes=4-' } });
    expect(res.status).toBe(206);
    expect(await res.text()).toBe(VIDEO.slice(4));
  });

  it('needs a signed-in user to create a link', async () => {
    const res = await fetch(`${base}/api/playback/m1/native-source`);
    expect(res.status).toBe(401);
  });

  it('rejects unknown links and links from a signed-out session', async () => {
    expect((await fetch(`${base}/api/playback/native-stream/nope`)).status).toBe(404);

    const sessionId = signIn();
    const link = await getLink(sessionId);
    sessions.revoke(sessionId);
    expect((await fetch(`${base}${link}`)).status).toBe(404);
    expect(upstreamUrls).toEqual([]);
  });

  it('no longer offers a way to start players on the server', async () => {
    for (const player of ['mpv', 'syncplay']) {
      const res = await fetch(`${base}/api/playback/external/${player}`, {
        method: 'POST',
        headers: { Cookie: `${SESSION_COOKIE}=${signIn()}` },
      });
      expect(res.status).toBe(404);
    }
  });
});

describe('StreamTicketStore', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('expires links after 12 hours', () => {
    vi.useFakeTimers();
    const store = new StreamTicketStore();
    const id = store.create({ sessionId: 's', itemId: 'i', mediaSourceId: 'm' });
    vi.advanceTimersByTime(12 * 60 * 60 * 1000 - 1);
    expect(store.get(id)).toMatchObject({ itemId: 'i' });
    vi.advanceTimersByTime(1);
    expect(store.get(id)).toBeNull();
  });
});
