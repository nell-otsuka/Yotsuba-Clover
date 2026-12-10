import { spawn } from 'node:child_process';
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
import { createUserRoutes } from '../routes/userRoutes.js';
import { JellyfinClient } from '../services/jellyfinClient.js';
import { SessionStore } from '../store/sessionStore.js';
import { UserProfileStore } from '../store/userProfileStore.js';

vi.mock('node:child_process', () => ({ spawn: vi.fn(() => ({ unref: vi.fn() })) }));

describe('external player launch', () => {
  let dir: string;
  let server: http.Server;
  let base: string;
  let profiles: UserProfileStore;
  let cookies: Record<string, string>;
  // Any file that exists is enough because spawn is mocked
  const customPath = process.execPath;
  const defaultPath = path.resolve('package.json');

  const call = (who: string, method: string, url: string, body: unknown) =>
    fetch(`${base}${url}`, {
      method,
      headers: { 'Content-Type': 'application/json', Cookie: `${SESSION_COOKIE}=${cookies[who]}` },
      body: JSON.stringify(body),
    });

  beforeEach(async () => {
    vi.mocked(spawn).mockClear();
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mieru-launch-'));
    const sessions = new SessionStore(dir);
    profiles = new UserProfileStore(dir, {
      syncplayServer: 'example.test:8999',
      syncplayRoom: 'Room',
      defaultMpvPath: defaultPath,
      defaultSyncplayPath: defaultPath,
    });
    profiles.setRole('moderator', 'moderator');
    cookies = {};
    for (const id of ['admin', 'moderator', 'watcher']) {
      cookies[id] = sessions.create({
        userId: id,
        username: id,
        isAdmin: id === 'admin',
        jellyfinToken: `tok-${id}`,
      }).sessionId;
    }
    const jellyfin = {
      getBaseUrl: () => 'http://jellyfin.test',
      getUser: async (id: string) => ({
        Id: id,
        Name: id,
        Policy: { IsAdministrator: id === 'admin' },
      }),
    } as unknown as JellyfinClient;

    const guards = createAuthMiddleware(sessions, profiles);
    const app = express();
    app.use(express.json());
    app.use(cookieParser());
    app.use('/api/users', createUserRoutes({ jellyfin, sessions, profiles, ...guards }));
    app.use('/api/playback', createPlaybackRoutes({ jellyfin, profiles, ...guards }));
    server = app.listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterEach(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it.each(['moderator', 'watcher'])('does not let a %s run a program on the server', async (who) => {
    const saved = await call(who, 'PATCH', '/api/users/me/profile', {
      accent: 'ice',
      mpvPath: customPath,
      syncplayPath: customPath,
    });
    expect(await saved.json()).toMatchObject({
      user: { accent: 'ice', mpvPath: '', syncplayPath: '' },
    });

    for (const player of ['mpv', 'syncplay']) {
      const res = await call(who, 'POST', `/api/playback/external/${player}`, { itemId: 'm1' });
      expect(res.status).toBe(403);
    }
    expect(spawn).not.toHaveBeenCalled();
  });

  it('lets an Admin set paths and launch both players', async () => {
    const saved = await call('admin', 'PATCH', '/api/users/me/profile', {
      mpvPath: customPath,
      syncplayPath: customPath,
    });
    expect(await saved.json()).toMatchObject({
      user: { mpvPath: customPath, syncplayPath: customPath },
    });

    for (const player of ['mpv', 'syncplay']) {
      const res = await call('admin', 'POST', `/api/playback/external/${player}`, { itemId: 'm1' });
      expect(res.status).toBe(200);
    }
    expect(vi.mocked(spawn).mock.calls.map(([file]) => file)).toEqual([customPath, customPath]);
  });

  it('ignores paths a non-admin saved earlier, including after promotion', () => {
    fs.writeFileSync(
      path.join(dir, 'users.json'),
      JSON.stringify({ watcher: { accent: 'ice', mpvPath: customPath, syncplayPath: customPath } })
    );
    const store = new UserProfileStore(dir, {
      syncplayServer: '',
      syncplayRoom: '',
      defaultMpvPath: defaultPath,
      defaultSyncplayPath: defaultPath,
    });
    expect(store.getPrefs('watcher', false)).toMatchObject({ mpvPath: '', syncplayPath: '' });

    store.setRole('watcher', 'member');
    expect(store.getPrefs('watcher', true)).toMatchObject({
      accent: 'ice',
      mpvPath: defaultPath,
      syncplayPath: defaultPath,
    });
  });
});
