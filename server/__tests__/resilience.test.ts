import fs from 'node:fs';
import http from 'node:http';
import net, { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WebSocket } from 'ws';
import { loadConfig } from '../config.js';
import { createApp } from '../index.js';
import { ArrClient } from '../services/arrClient.js';
import { QbitClient } from '../services/qbitClient.js';
import { SeerrClient } from '../services/seerrClient.js';
import { ServiceKeyLoader } from '../services/serviceKeyLoader.js';
import { attachSyncplayBridge, parseBrowserCommand } from '../services/syncplayBridge.js';
import { readJsonFile, writeJsonFile } from '../store/jsonFile.js';
import { SessionStore } from '../store/sessionStore.js';

const listen = async (server: http.Server) => {
  server.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  return (server.address() as AddressInfo).port;
};
const stop = async (server: http.Server) => {
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
};

describe('server resilience', () => {
  let dir: string;
  let jellyfin: http.Server;
  let server: http.Server;
  let port: number;
  let cookie: string;
  let answer: http.RequestListener;
  const deviceIds: string[] = [];

  const get = (url: string, headers: Record<string, string> = { cookie }) =>
    fetch(`http://127.0.0.1:${port}${url}`, { headers });
  const signIn = (body: string | undefined, type = 'application/json') =>
    fetch(`http://127.0.0.1:${port}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': type },
      body,
    });
  const upgrade = (url: string, cookieHeader: string) =>
    new Promise<string>((resolve) => {
      let reply = '';
      const socket = net.connect(port, '127.0.0.1', () =>
        socket.write(
          `GET ${url} HTTP/1.1\r\nHost: x\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n` +
            `Sec-WebSocket-Version: 13\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nCookie: ${cookieHeader}\r\n\r\n`
        )
      );
      socket.on('data', (chunk) => (reply += chunk));
      socket.on('close', () => resolve(reply.split('\r\n')[0]));
    });

  beforeEach(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mieru-resilience-'));
    deviceIds.length = 0;
    answer = (_req, res) => res.end('{}');
    jellyfin = http.createServer((req, res) => {
      if (req.url === '/Users/AuthenticateByName') {
        deviceIds.push(/DeviceId="([^"]+)"/.exec(String(req.headers.authorization))?.[1] ?? '');
        res.end(
          JSON.stringify({ AccessToken: 'secret-token', User: { Id: 'u1', Name: 'Mika', Policy: {} } })
        );
        return;
      }
      answer(req, res);
    });
    const jellyfinUrl = `http://127.0.0.1:${await listen(jellyfin)}`;
    const { app, sessions } = createApp({ ...loadConfig(), jellyfinUrl, dataDir: dir });
    server = http.createServer(app);
    attachSyncplayBridge(server, sessions);
    port = await listen(server);
    const res = await signIn('{"username":"Mika","password":"x"}');
    cookie = String(res.headers.get('set-cookie')).split(';')[0];
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await stop(server);
    await stop(jellyfin);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it.each(['__proto__', 'constructor', 'toString'])('does not accept %s as a session', async (id) => {
    const res = await get('/api/anilist/config', { cookie: `mieru_session=${id}` });
    expect(res.status).toBe(401);
    expect(await upgrade('/api/ws/syncplay', `mieru_session=${id}`)).toContain('401');
  });

  it('answers live connections with damaged cookies or unknown addresses', async () => {
    expect(await upgrade('/api/ws/syncplay', 'a=%E0%A4%A')).toContain('401');
    expect(await upgrade('/nope', cookie)).toContain('404');
  });

  it('survives broken Syncplay messages', async () => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/api/ws/syncplay`, { headers: { cookie } });
    await new Promise((resolve) => ws.once('open', resolve));
    ws.on('error', () => undefined);
    ws.send('null');
    ws.send('{"type":"join","server":5}');
    const closed = new Promise((resolve) => ws.once('close', resolve));
    (ws as unknown as { _socket: net.Socket })._socket.write(Buffer.alloc(5, 0xff));
    await closed;
    expect((await get('/api/health')).status).toBe(200);
  });

  it.each([
    ['broken JSON', '{"a":', 'application/json', 400],
    ['no body', undefined, 'application/json', 400],
    ['plain text', 'hi', 'text/plain', 400],
    ['wrong types', '{"username":{"a":1}}', 'application/json', 400],
    ['a huge body', JSON.stringify({ a: 'x'.repeat(9_000_000) }), 'application/json', 413],
  ])('answers sign-in with %s in plain words', async (_name, body, type, status) => {
    const res = await signIn(body, type);
    expect(res.status).toBe(status);
    expect(Object.keys((await res.json()) as object)).toEqual(['error']);
  });

  it('answers unknown API addresses with an error instead of the app', async () => {
    const res = await get('/api/nope');
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: 'Not found' });
  });

  it('keeps people signed in while Jellyfin is unavailable', async () => {
    answer = (_req, res) => res.destroy();
    expect(await (await get('/api/auth/me')).json()).toMatchObject({ user: { username: 'Mika' } });
    answer = (_req, res) => res.writeHead(503).end();
    expect(await (await get('/api/auth/me')).json()).toMatchObject({ user: { username: 'Mika' } });
  });

  it('signs out when Jellyfin no longer accepts the sign-in', async () => {
    answer = (_req, res) => res.writeHead(401).end();
    expect(await (await get('/api/auth/me')).json()).toEqual({ user: null });
    expect((await get('/api/anilist/config')).status).toBe(401);
  });

  it('gives every sign-in its own Jellyfin device', async () => {
    await signIn('{"username":"Mika","password":"x"}');
    expect(deviceIds).toHaveLength(2);
    expect(deviceIds[0]).toBeTruthy();
    expect(deviceIds[0]).not.toBe(deviceIds[1]);
  });

  it('survives Jellyfin stopping in the middle of a video', async () => {
    answer = (_req, res) => {
      res.writeHead(200, { 'Content-Type': 'video/mp4', 'Content-Length': '1000000' });
      res.write(Buffer.alloc(1000), () => setTimeout(() => res.destroy(), 20));
    };
    const res = await get('/api/playback/proxy/hls/v1/hls1/main/0.mp4');
    await expect(res.arrayBuffer()).rejects.toThrow();
    expect((await get('/api/health')).status).toBe(200);
  });

  it.each(['api_key', 'ApiKey'])('never sends the Jellyfin token in a playlist (%s)', async (name) => {
    const seen: string[] = [];
    answer = (req, res) => {
      seen.push(String(req.url));
      res.end(`#EXTM3U\nmain.m3u8?a=1&${name}=secret-token&b=2\n#EXT-X-MAP:URI="i.mp4?${name}=secret-token&c=3"\n`);
    };
    const text = await (await get(`/api/playback/proxy/hls/v1/main.m3u8?${name}=other`)).text();
    expect(text).toBe('#EXTM3U\nmain.m3u8?a=1&b=2\n#EXT-X-MAP:URI="i.mp4?c=3"\n');
    expect(seen[0]).toContain('api_key=secret-token');
    expect(seen[0]).not.toContain('other');
  });
});

describe('Syncplay commands', () => {
  it.each(['null', '5', '[]', '{', '{"type":5}', '{"type":"chat","message":5}', '{"type":"state","position":"x"}'])(
    'ignores %s',
    (raw) => expect(parseBrowserCommand(raw)).toBeNull()
  );

  it('accepts normal commands', () => {
    const join = { type: 'join', server: 'syncplay.pl:8999', room: 'Movie Night', durationSec: 90 };
    expect(parseBrowserCommand(JSON.stringify(join))).toEqual(join);
  });
});

describe('saved files', () => {
  let file: string;
  beforeEach(() => {
    file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'mieru-json-')), 'sessions.json');
  });
  afterEach(() => {
    vi.restoreAllMocks();
    fs.rmSync(path.dirname(file), { recursive: true, force: true });
  });

  it('are complete and leave no temporary file', () => {
    writeJsonFile(file, { a: 1 });
    writeJsonFile(file, { a: 2 });
    expect(readJsonFile(file)).toEqual({ a: 2 });
    expect(fs.readdirSync(path.dirname(file))).toEqual(['sessions.json']);
  });

  it('are kept as a copy when damaged, and the app still starts', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    fs.writeFileSync(file, '{"abc": {"userId"');
    const store = new SessionStore(path.dirname(file));
    expect(store.get('abc')).toBeNull();
    expect(fs.readFileSync(`${file}.damaged`, 'utf8')).toBe('{"abc": {"userId"');
  });
});

describe('Cancel & Wipe', () => {
  it('waits for a running search, which can still grab a release', async () => {
    let checks = 0;
    const command = (id: number, status: string) => ({ name: 'SeasonSearch', status, body: { seriesId: id } });
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.endsWith('/series')) return Response.json([{ id: 7, tmdbId: 1, title: 'X' }]);
        if (url.endsWith('/command'))
          return Response.json([command(7, ++checks > 1 ? 'completed' : 'started'), command(8, 'started')]);
        if (url.includes('/history/series?seriesId=7') && checks > 1)
          return Response.json([{ eventType: 'grabbed', downloadId: 'LATE' }]);
        return Response.json({ records: [] });
      })
    );
    const deleteTorrents = vi.fn(async () => undefined);
    const arr = new ArrClient(
      { sonarr: 'http://sonarr', radarr: '', prowlarr: '', bazarr: '', jellyfin: '' },
      { getKeys: () => ({ sonarr: 'k' }) } as unknown as ServiceKeyLoader,
      { deleteTorrents } as unknown as QbitClient,
      { deleteMediaRecordByTmdb: async () => undefined } as unknown as SeerrClient
    );
    await arr.cancelAndWipe({ tmdbId: 1, format: 'tv', title: 'X' });
    expect(deleteTorrents).toHaveBeenCalledWith(['LATE'], true);
    vi.unstubAllGlobals();
  });

  it('removes a torrent that was grabbed before the queue knows about it', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.endsWith('/command')) return Response.json([]);
        if (url.endsWith('/movie')) return Response.json([{ id: 7, tmdbId: 1 }]);
        if (url.includes('/history/movie?movieId=7'))
          return Response.json([
            { eventType: 'grabbed', downloadId: 'ABC' },
            { eventType: 'downloadFailed', downloadId: 'OLD' },
          ]);
        return Response.json({ records: [] });
      })
    );
    const deleteTorrents = vi.fn(async () => undefined);
    const arr = new ArrClient(
      { sonarr: '', radarr: 'http://radarr', prowlarr: '', bazarr: '', jellyfin: '' },
      { getKeys: () => ({ radarr: 'k' }) } as unknown as ServiceKeyLoader,
      { deleteTorrents } as unknown as QbitClient,
      { deleteMediaRecordByTmdb: async () => undefined } as unknown as SeerrClient
    );
    await arr.cancelAndWipe({ tmdbId: 1, format: 'movie', title: 'X' });
    expect(deleteTorrents).toHaveBeenCalledWith(['ABC'], true);
    vi.unstubAllGlobals();
  });
});
