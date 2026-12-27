import fs from 'node:fs';
import http from 'node:http';
import { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import cookieParser from 'cookie-parser';
import express from 'express';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAuthMiddleware, SESSION_COOKIE } from '../middleware/auth.js';
import {
  createPlaybackRoutes,
  hasUnsafeRawPath,
  isSafeHlsSubPath,
  subtitleTrackRank,
} from '../routes/playbackRoutes.js';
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
    const profiles = new UserProfileStore(dir, { syncplayServer: '' });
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

  it('gives players the subtitles of the same video only', async () => {
    const link = await getLink(signIn());
    const res = await fetch(`${base}${link}/sub/7/English-SDH.vtt`);
    expect(res.status).toBe(200);
    expect(upstreamUrls[0]).toContain('/Videos/m1/m1/Subtitles/7/0/Stream.vtt?');
    await fetch(`${base}${link}/sub/8/English.ass`);
    expect(upstreamUrls[1]).toContain('/Subtitles/8/0/Stream.ass?');
    expect((await fetch(`${base}/api/playback/native-stream/nope/sub/7/x.vtt`)).status).toBe(404);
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

  it('expires links after 12 hours and prunes expired tickets on get()', () => {
    vi.useFakeTimers();
    const store = new StreamTicketStore({ maxTickets: 2, maxTicketsPerSession: 2 });
    const id = store.create({ sessionId: 's', itemId: 'i', mediaSourceId: 'm' });
    vi.advanceTimersByTime(12 * 60 * 60 * 1000 - 1);
    expect(store.get(id)).toMatchObject({ itemId: 'i' });
    vi.advanceTimersByTime(1);
    expect(store.get(id)).toBeNull();
  });

  it('enforces per-session and global ticket caps', () => {
    const store = new StreamTicketStore({ maxTickets: 3, maxTicketsPerSession: 2 });
    const s1a = store.create({ sessionId: 's1', itemId: 'a', mediaSourceId: 'm' });
    const s1b = store.create({ sessionId: 's1', itemId: 'b', mediaSourceId: 'm' });
    const s1c = store.create({ sessionId: 's1', itemId: 'c', mediaSourceId: 'm' });
    // Per-session cap evicted oldest ticket for s1
    expect(store.get(s1a)).toBeNull();
    expect(store.get(s1b)).toMatchObject({ itemId: 'b' });
    expect(store.get(s1c)).toMatchObject({ itemId: 'c' });

    const s2a = store.create({ sessionId: 's2', itemId: 'd', mediaSourceId: 'm' });
    const s2b = store.create({ sessionId: 's2', itemId: 'e', mediaSourceId: 'm' });
    // Global cap of 3 evicted oldest tickets across sessions
    expect(store.get(s1b)).toBeNull();
    expect(store.get(s1c)).toMatchObject({ itemId: 'c' });
    expect(store.get(s2a)).toMatchObject({ itemId: 'd' });
    expect(store.get(s2b)).toMatchObject({ itemId: 'e' });
  });
});

describe('playbackRoutes helpers and hardening', () => {
  it('validates HLS sub-paths strictly against traversal and backslashes', () => {
    expect(isSafeHlsSubPath('master.m3u8')).toBe(true);
    expect(isSafeHlsSubPath('hls1/main/0.mp4')).toBe(true);
    expect(isSafeHlsSubPath('../secret')).toBe(false);
    expect(isSafeHlsSubPath('hls1/../../secret')).toBe(false);
    expect(isSafeHlsSubPath('%2e%2e/secret')).toBe(false);
    expect(isSafeHlsSubPath('hls1\\main\\0.mp4')).toBe(false);
    expect(isSafeHlsSubPath('/leading/slash.m3u8')).toBe(false);
    expect(isSafeHlsSubPath('bad//segment.mp4')).toBe(false);
    expect(isSafeHlsSubPath('bad%ZZpath')).toBe(false);

    expect(hasUnsafeRawPath('/api/playback/proxy/hls/v1/master.m3u8?a=1')).toBe(false);
    expect(hasUnsafeRawPath('/api/playback/proxy/hls/v1/%2e%2e/secret')).toBe(true);
    expect(hasUnsafeRawPath('/api/playback/proxy/hls/v1/a%5cb')).toBe(true);
    expect(hasUnsafeRawPath('/api/playback/proxy/hls/v1/../x')).toBe(true);
  });

  it('ranks English full dialogue ahead of SDH, signs/songs, and other languages', () => {
    const tracks = [
      { language: 'spa', label: 'Spanish', codec: 'ass', isSignsOrForced: false },
      { language: 'eng', label: 'English Signs & Songs', codec: 'ass', isSignsOrForced: true },
      { language: 'eng', label: 'English SDH', codec: 'ass', isSignsOrForced: false },
      { language: 'eng', label: 'English', codec: 'srt', isSignsOrForced: false },
      { language: 'eng', label: 'English', codec: 'ass', isSignsOrForced: false },
    ];
    const sorted = [...tracks].sort((a, b) => subtitleTrackRank(a, 'en') - subtitleTrackRank(b, 'en'));
    expect(sorted.map((t) => `${t.language}:${t.label}:${t.codec}`)).toEqual([
      'eng:English:ass',
      'eng:English:srt',
      'eng:English SDH:ass',
      'eng:English Signs & Songs:ass',
      'spa:Spanish:ass',
    ]);
  });

  it('only accepts GET for HLS proxy and rejects encoded traversal', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yotsuba-hls-'));
    const sessions = new SessionStore(dir);
    const profiles = new UserProfileStore(dir, { syncplayServer: '' });
    const app = express();
    app.use(cookieParser());
    app.use(express.json());
    const recorded: { method: string; url: string }[] = [];
    const upstream = await listen((req, res) => {
      recorded.push({ method: req.method || 'GET', url: req.url || '' });
      if ((req.url || '').includes('/Videos/ActiveEncodings')) {
        res.writeHead(204).end();
        return;
      }
      if ((req.url || '').includes('/Sessions/Playing/Stopped')) {
        res.writeHead(204).end();
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/vnd.apple.mpegurl' });
      res.end('#EXTM3U\n');
    });
    const jellyfin = {
      getBaseUrl: () => upstream.url,
      authHeader: () => 'MediaBrowser Token="t"',
      getItem: async () => ({
        Id: 'v1',
        Name: 'Silent Video',
        MediaSources: [
          {
            Id: 'm1',
            Container: 'mp4',
            MediaStreams: [
              { Index: 0, Type: 'Video', Codec: 'h264', BitDepth: 8 },
              { Index: 1, Type: 'Subtitle', Language: 'eng', Codec: 'ass', Title: 'Full' },
            ],
          },
        ],
      }),
      getSeriesEpisodes: async () => [],
    } as unknown as JellyfinClient;
    app.use(
      '/api/playback',
      createPlaybackRoutes({
        jellyfin,
        sessions,
        requireAuth: createAuthMiddleware(sessions, profiles).requireAuth,
      })
    );
    const yotsuba = await listen(app);
    const cookie = `${SESSION_COOKIE}=${
      sessions.create({ userId: 'u', username: 'u', isAdmin: false, jellyfinToken: 't' }).sessionId
    }`;

    try {
      // Info omits audioStreamIndex when 0 audio tracks and drops assUrl
      const infoRes = await fetch(`${yotsuba.url}/api/playback/v1/info`, {
        headers: { Cookie: cookie },
      });
      const info = (await infoRes.json()) as {
        hlsBaseUrl: string;
        subtitleTracks: Record<string, unknown>[];
      };
      expect(info.hlsBaseUrl).not.toContain('audioStreamIndex');
      expect('assUrl' in info.subtitleTracks[0]).toBe(false);

      // Non-GET rejected
      const postRes = await fetch(`${yotsuba.url}/api/playback/proxy/hls/v1/master.m3u8`, {
        method: 'POST',
        headers: { Cookie: cookie },
      });
      expect(postRes.status).toBe(404);

      // Encoded traversal and backslashes rejected (sent raw so fetch does not pre-normalize)
      const rawStatus = (rawPath: string) =>
        new Promise<number>((resolve, reject) => {
          const url = new URL(yotsuba.url);
          const req = http.request(
            {
              hostname: url.hostname,
              port: url.port,
              path: rawPath,
              method: 'GET',
              headers: { Cookie: cookie },
            },
            (res) => {
              res.resume();
              resolve(res.statusCode || 0);
            }
          );
          req.on('error', reject);
          req.end();
        });
      expect(await rawStatus('/api/playback/proxy/hls/v1/%2e%2e/secret')).toBe(400);
      expect(await rawStatus('/api/playback/proxy/hls/v1/hls1%5cmain%5c0.mp4')).toBe(400);

      // master.m3u8 creates unique PlaySessionId including audio index/codec/nonce
      await fetch(
        `${yotsuba.url}/api/playback/proxy/hls/v1/master.m3u8?audioStreamIndex=2&allowHevc=1`,
        { headers: { Cookie: cookie } }
      );
      const firstHls = recorded.find((r) => r.url.includes('/Videos/v1/master.m3u8'));
      expect(firstHls?.url).toMatch(/PlaySessionId=yotsuba-[0-9a-f]+-v1-a2-hevc_aac-[0-9a-f]{12}/);

      // Stopping playback calls Jellyfin DELETE /Videos/ActiveEncodings for that transcode
      await fetch(`${yotsuba.url}/api/playback/progress`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookie },
        body: JSON.stringify({ itemId: 'v1', positionSec: 10, stopped: true }),
      });
      expect(
        recorded.some((r) => r.method === 'DELETE' && r.url.includes('/Videos/ActiveEncodings'))
      ).toBe(true);
    } finally {
      for (const s of [upstream.server, yotsuba.server]) {
        s.closeAllConnections();
        await new Promise((resolve) => s.close(resolve));
      }
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
