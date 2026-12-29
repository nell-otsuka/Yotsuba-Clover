import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import cookieParser from 'cookie-parser';
import express from 'express';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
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
  let stop: (signal?: AbortSignal) => Promise<Response>;
  let onAsked: ((req: http.IncomingMessage, res: http.ServerResponse) => boolean) | undefined;

  beforeEach(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yotsuba-playback-'));
    asked = [];
    contentType = 'application/vnd.apple.mpegurl';
    onAsked = undefined;
    const jellyfin = await listen((req, res) => {
      asked.push(req.url ?? '');
      if (onAsked?.(req, res)) return;
      res.setHeader('Content-Type', contentType);
      res.end(PLAYLIST);
    });
    const sessions = new SessionStore(dir);
    const profiles = new UserProfileStore(dir, { syncplayServer: '' });
    const { sessionId } = sessions.create({
      userId: 'watcher', username: 'watcher', isAdmin: false, jellyfinToken: TOKEN,
    });
    const app = express().use(cookieParser(), express.json());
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
    stop = (signal) =>
      fetch(`${yotsuba.url}/api/playback/progress`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: `${SESSION_COOKIE}=${sessionId}` },
        body: JSON.stringify({ itemId: 'm1', positionSec: 10, stopped: true }),
        signal,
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

  const endings = () => asked.filter((url) => url.includes('/Videos/ActiveEncodings'));

  it('ends the conversion when the viewer is gone before Jellyfin saved the position', async () => {
    await get('master.m3u8');
    const leave = new AbortController();
    onAsked = (req, res) => {
      if (!req.url?.includes('/Sessions/Playing/Stopped')) return false;
      leave.abort();
      setTimeout(() => res.writeHead(204).end(), 50);
      return true;
    };
    await expect(stop(leave.signal)).rejects.toThrow();
    await vi.waitFor(() => expect(endings()).toHaveLength(1));
  });

  it('leaves a conversion alone that started while the last position was saved', async () => {
    await get('master.m3u8');
    let save = () => {};
    onAsked = (req, res) => {
      if (!req.url?.includes('/Sessions/Playing/Stopped')) return false;
      save = () => res.writeHead(204).end();
      return true;
    };
    const stopping = stop();
    await vi.waitFor(() => expect(asked.some((url) => url.includes('/Sessions/Playing/Stopped'))).toBe(true));
    await get('master.m3u8');
    // The new one ends the old one by itself
    await vi.waitFor(() => expect(endings()).toHaveLength(1));
    save();
    await stopping;
    expect(endings()).toHaveLength(1);
  });

  it('ends the conversion also when Jellyfin does not save the position', async () => {
    await get('master.m3u8');
    onAsked = (req, res) => {
      if (!req.url?.includes('/Sessions/Playing/Stopped')) return false;
      res.destroy();
      return true;
    };
    expect((await stop()).status).toBe(502);
    expect(endings()).toHaveLength(1);
  });

  it('forgets a conversion that never started', async () => {
    onAsked = (req, res) => {
      if (!req.url?.includes('master.m3u8')) return false;
      res.destroy();
      return true;
    };
    expect((await get('master.m3u8')).status).toBe(502);
    await stop();
    expect(endings()).toEqual([]);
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
