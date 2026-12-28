import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import cookieParser from 'cookie-parser';
import express from 'express';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createAuthMiddleware, SESSION_COOKIE } from '../middleware/auth.js';
import { createPlaybackRoutes } from '../routes/playbackRoutes.js';
import type { JellyfinClient } from '../services/jellyfinClient.js';
import { SessionStore } from '../store/sessionStore.js';
import { UserProfileStore } from '../store/userProfileStore.js';

const TOKEN = 'secret-token';
const PLAYLIST = [
  '#EXTM3U',
  `main.m3u8?api_key=${TOKEN}&a=1`,
  `main.m3u8?a=1&ApiKey=${TOKEN}`,
  `main.m3u8?a=1&X-Emby-Token=${TOKEN}&b=2`,
  `#EXT-X-MAP:URI="hls1/main/-1.mp4?x-emby-token=${TOKEN}"`,
].join('\n');

function listen(handler: http.RequestListener): Promise<{ server: http.Server; url: string }> {
  return new Promise((resolve) => {
    const server = http.createServer(handler).listen(0, '127.0.0.1', () => {
      resolve({ server, url: `http://127.0.0.1:${(server.address() as AddressInfo).port}` });
    });
  });
}

describe('converted video', () => {
  let dir: string;
  let servers: http.Server[];
  let asked: string[];
  let contentType: string;
  let get: (subPath: string) => Promise<Response>;

  beforeEach(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yotsuba-playback-'));
    asked = [];
    contentType = 'application/vnd.apple.mpegurl';
    const jellyfin = await listen((req, res) => {
      asked.push(req.url ?? '');
      res.setHeader('Content-Type', contentType);
      res.end(PLAYLIST);
    });
    const sessions = new SessionStore(dir);
    const profiles = new UserProfileStore(dir, { syncplayServer: '' });
    const { sessionId } = sessions.create({
      userId: 'watcher', username: 'watcher', isAdmin: false, jellyfinToken: TOKEN,
    });
    const app = express().use(cookieParser());
    app.use(
      '/api/playback',
      createPlaybackRoutes({
        jellyfin: {
          getBaseUrl: () => jellyfin.url,
          authHeader: () => 'MediaBrowser',
        } as unknown as JellyfinClient,
        sessions,
        requireAuth: createAuthMiddleware(sessions, profiles).requireAuth,
      })
    );
    const yotsuba = await listen(app);
    servers = [jellyfin.server, yotsuba.server];
    get = (subPath) =>
      fetch(`${yotsuba.url}/api/playback/proxy/hls/m1/${subPath}`, {
        headers: { Cookie: `${SESSION_COOKIE}=${sessionId}` },
      });
  });

  afterEach(async () => {
    for (const server of servers) {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    }
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('never shows the token of the viewer in a playlist, however its name is written', async () => {
    for (const name of ['master.m3u8', 'MASTER.M3U8', 'main.M3u8']) {
      const text = await (await get(name)).text();
      expect(text, name).not.toContain(TOKEN);
      expect(text, name).toContain('main.m3u8?a=1&b=2');
    }
  });

  it('knows a playlist by its type when the name does not say it', async () => {
    contentType = 'application/x-mpegURL; charset=utf-8';
    expect(await (await get('hls1/main/0.ts')).text()).not.toContain(TOKEN);
  });

  it('starts a conversion for the main playlist in any spelling', async () => {
    await get('Master.M3U8?quality=original');
    expect(asked[0]).toContain('PlaySessionId=yotsuba-');
    expect(asked[0]).not.toContain('quality=');
  });

  it('replaces a token from outside with the one of the session', async () => {
    await get('main.m3u8?X-Emby-Token=stolen&ApiKey=stolen');
    expect(asked[0]).not.toContain('stolen');
    expect(asked[0]).toContain(`api_key=${TOKEN}`);
  });

  it('opens only files of a conversion', async () => {
    contentType = 'video/mp4';
    for (const name of ['stream', 'stream.mkv', 'Trickplay/320/0.jpg', 'main.m3u8%252F..%252Fx', 'main.mp4%253Fx']) {
      expect((await get(name)).status, name).toBe(400);
    }
    expect(asked).toEqual([]);
    for (const name of ['hls1/main/-1.mp4', 'hls1/main/12.m4s', 'main.ts', 'sub/3/stream.vtt']) {
      expect((await get(name)).status, name).toBe(200);
    }
  });
});
