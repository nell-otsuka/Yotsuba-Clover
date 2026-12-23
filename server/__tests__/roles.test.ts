import fs from 'node:fs';
import http from 'node:http';
import { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import cookieParser from 'cookie-parser';
import express from 'express';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAuthMiddleware, SESSION_COOKIE } from '../middleware/auth.js';
import { createAuthRoutes } from '../routes/authRoutes.js';
import { createDiscoverRoutes } from '../routes/discoverRoutes.js';
import { createDownloadsRoutes } from '../routes/downloadsRoutes.js';
import { createSettingsRoutes } from '../routes/settingsRoutes.js';
import { createSystemRoutes } from '../routes/systemRoutes.js';
import { createUserRoutes } from '../routes/userRoutes.js';
import { ArrClient } from '../services/arrClient.js';
import { BazarrClient } from '../services/bazarrClient.js';
import { DownloadRemover } from '../services/downloadRemover.js';
import { ArrTitles } from '../services/downloads/arrTitles.js';
import { DownloadManager } from '../services/downloads/downloadManager.js';
import { DownloadOverviewReader } from '../services/downloads/downloadOverview.js';
import { JellyfinClient } from '../services/jellyfinClient.js';
import { SeerrClient } from '../services/seerrClient.js';
import { ServiceKeyLoader } from '../services/serviceKeyLoader.js';
import { SystemService } from '../services/systemService.js';
import { VpnService } from '../services/vpnService.js';
import { CatalogStore } from '../store/catalogStore.js';
import { ServerSettingsStore } from '../store/serverSettingsStore.js';
import { SessionStore } from '../store/sessionStore.js';
import { UserProfileStore } from '../store/userProfileStore.js';
import { JellyfinUserDto } from '../types.js';

describe('JellyfinClient.setUserAdmin', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('preserves existing policy fields when changing the admin flag', async () => {
    const policy = {
      IsAdministrator: false,
      EnableAllFolders: false,
      EnabledFolders: ['anime'],
      MaxParentalRating: 13,
    };
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(Response.json({ Id: 'u-1', Name: 'Mika', Policy: policy }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));

    const client = new JellyfinClient('http://127.0.0.1:8096');
    const updated = await client.setUserAdmin('admin-tok', 'u-1', true);

    const [url, init] = fetchSpy.mock.calls[1];
    expect(url).toBe('http://127.0.0.1:8096/Users/u-1/Policy');
    expect(init?.method).toBe('POST');
    expect(JSON.parse(String(init?.body))).toEqual({ ...policy, IsAdministrator: true });
    expect(updated.Policy?.IsAdministrator).toBe(true);
  });

  it('does not write the policy when the admin flag is already correct', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(
        Response.json({ Id: 'u-1', Name: 'Mika', Policy: { IsAdministrator: false } })
      );

    await new JellyfinClient('http://127.0.0.1:8096').setUserAdmin('admin-tok', 'u-1', false);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });
});

describe('role permissions', () => {
  let dir: string;
  let server: http.Server;
  let base: string;
  let sessions: SessionStore;
  let profiles: UserProfileStore;
  let users: Record<string, JellyfinUserDto>;
  let cookies: Record<'admin' | 'mod' | 'watcher', string>;
  const listUsers = vi.fn();
  const mutation = vi.fn();
  const running = { id: 'd1', startedBy: 'app', tmdbId: 5, format: 'tv', season: 1, step: 'downloading' };

  const call = (who: keyof typeof cookies | null, method: string, url: string, body?: unknown) =>
    fetch(`${base}${url}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(who ? { Cookie: `${SESSION_COOKIE}=${cookies[who]}` } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });

  beforeEach(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yotsuba-roles-'));
    sessions = new SessionStore(dir);
    profiles = new UserProfileStore(dir, {
      syncplayServer: '',
      defaultMpvPath: '',
      defaultSyncplayPath: '',
    });
    users = {
      admin: { Id: 'admin', Name: 'Admin', Policy: { IsAdministrator: true } },
      mod: { Id: 'mod', Name: 'Mod', Policy: { IsAdministrator: false } },
      watcher: { Id: 'watcher', Name: 'Watcher', Policy: { IsAdministrator: false } },
    };
    profiles.setRole('mod', 'moderator');
    const signIn = (id: string) =>
      sessions.create({
        userId: id,
        username: id,
        isAdmin: id === 'admin',
        jellyfinToken: `tok-${id}`,
      }).sessionId;
    cookies = { admin: signIn('admin'), mod: signIn('mod'), watcher: signIn('watcher') };

    listUsers.mockReset().mockImplementation(async () => Object.values(users));
    mutation.mockReset().mockResolvedValue({});
    const jellyfin = {
      listUsers,
      getPublicUsers: async () => [users.admin],
      getUser: async (id: string) => users[id],
      authenticateByName: async (username: string) => ({
        AccessToken: `tok-${username}`,
        User: users[username],
      }),
      getPlaybackThresholds: vi.fn(async () => ({
        minResumePct: 5,
        maxResumePct: 92,
        minResumeDurationSeconds: 300,
      })),
      setUserAdmin: async (_token: string, id: string, isAdmin: boolean) => {
        users[id] = { ...users[id], Policy: { IsAdministrator: isAdmin } };
        return users[id];
      },
      createUser: mutation,
      deleteUser: mutation,
      resetPassword: mutation,
      refreshLibrary: mutation,
      fetchAvatarStream: async () =>
        new Response(Buffer.from('avatar'), {
          status: 200,
          headers: { 'content-type': 'image/png' },
        }),
    } as unknown as JellyfinClient;
    const seerr = {
      discover: async () => [],
      search: async () => [],
    } as unknown as SeerrClient;
    const arr = {
      syncProwlarrIndexers: mutation,
    } as unknown as ArrClient;
    const system = {
      getStatus: async () => ({ services: [] }),
    } as unknown as SystemService;
    const vpn = { switchNode: mutation } as unknown as VpnService;

    const keyLoader = { getKeys: () => ({ jellyfin: 'server-jf-key' }) } as unknown as ServiceKeyLoader;
    const guards = createAuthMiddleware(sessions, profiles);
    const app = express();
    app.use(express.json());
    app.use(cookieParser());
    app.use('/api/auth', createAuthRoutes({ jellyfin, sessions, profiles, keyLoader }));
    app.use('/api/users', createUserRoutes({ jellyfin, sessions, profiles, keyLoader, ...guards }));
    app.use('/api/discover', createDiscoverRoutes({ seerr, ...guards }));
    app.use(
      '/api/downloads',
      createDownloadsRoutes({
        manager: {
          searchReleases: async () => ({ releases: [] }),
          list: () => [{ id: 'd1' }],
          start: mutation,
          episodesOf: () => null,
          isRunning: (_target: unknown, season: number) => season === 1,
          retry: mutation,
          cancel: mutation,
          dismiss: mutation,
          forget: mutation,
          searchSubtitles: mutation,
        } as unknown as DownloadManager,
        overview: {
          read: async () => ({ downloads: [running] }),
          readRecent: async () => [],
        } as unknown as DownloadOverviewReader,
        remover: { deleteTitle: mutation, deleteSeason: mutation } as unknown as DownloadRemover,
        titles: { findExisting: mutation } as unknown as ArrTitles,
        bazarr: { searchMissing: mutation } as unknown as BazarrClient,
        catalog: new CatalogStore(dir),
        ...guards,
      })
    );
    app.use(
      '/api/settings',
      createSettingsRoutes({
        settings: new ServerSettingsStore(dir),
        bazarr: {
          getOpenSubtitles: async () => ({ username: null, loginFailed: false }),
          saveOpenSubtitles: mutation,
          removeOpenSubtitles: mutation,
        },
        openSubtitlesApiKey: '',
        ...guards,
      })
    );
    app.use('/api/system', createSystemRoutes({ system, vpn, jellyfin, arr, seerr, ...guards }));
    server = app.listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterEach(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it.each([
    '/api/users',
    '/api/discover',
    '/api/downloads',
    '/api/downloads/recent',
    '/api/downloads/releases?tmdbId=1&format=movie&title=Alien',
    '/api/system/status',
  ])('lets Admins and Moderators read %s but not Watchers', async (url) => {
    expect((await call('admin', 'GET', url)).status).toBe(200);
    expect((await call('mod', 'GET', url)).status).toBe(200);
    expect((await call('watcher', 'GET', url)).status).toBe(403);
    expect((await call(null, 'GET', url)).status).toBe(401);
  });

  it.each([
    ['POST', '/api/users'],
    ['DELETE', '/api/users/watcher'],
    ['POST', '/api/users/watcher/reset-password'],
    ['PATCH', '/api/users/watcher/role'],
    ['POST', '/api/system/seerr/seasons'],
    ['POST', '/api/downloads'],
    ['POST', '/api/downloads/d1/retry'],
    ['POST', '/api/downloads/d1/cancel'],
    ['POST', '/api/downloads/d1/subtitles'],
    ['DELETE', '/api/downloads/d1'],
    ['POST', '/api/downloads/free'],
    ['POST', '/api/downloads/subtitles'],
    ['POST', '/api/system/vpn/switch'],
    ['POST', '/api/system/jellyfin/scan'],
    ['POST', '/api/system/prowlarr/sync'],
    ['PUT', '/api/settings/general'],
    ['PUT', '/api/settings/subtitles'],
    ['DELETE', '/api/settings/subtitles'],
  ])('blocks Moderators from %s %s', async (method, url) => {
    expect((await call('mod', method, url, { role: 'admin' })).status).toBe(403);
    expect(mutation).not.toHaveBeenCalled();
  });

  it('shows the subtitle account to Admins only', async () => {
    expect((await call('admin', 'GET', '/api/settings/subtitles')).status).toBe(200);
    expect((await call('mod', 'GET', '/api/settings/subtitles')).status).toBe(403);
    expect((await call('watcher', 'GET', '/api/settings/subtitles')).status).toBe(403);
  });

  it('asks before it replaces a running download', async () => {
    const start = (body: object) =>
      call('admin', 'POST', '/api/downloads', { tmdbId: 5, format: 'tv', season: 1, ...body });
    expect((await start({ releaseId: 'abc' })).status).toBe(409);
    expect(mutation).not.toHaveBeenCalled();
    expect((await start({ replace: true, releaseId: 'abc' })).status).toBe(200);
    expect(mutation).toHaveBeenLastCalledWith(expect.objectContaining({ tmdbId: 5 }), 1, 'abc');
    expect((await start({ season: 2, releaseId: 'abc' })).status).toBe(200);
  });

  it('never downloads without a picked release', async () => {
    const res = await call('admin', 'POST', '/api/downloads', { tmdbId: 5, format: 'tv', season: 2 });
    expect(res.status).not.toBe(200);
    expect(mutation).not.toHaveBeenCalled();
  });

  it('lets every signed-in user read general settings, but only Admins change them', async () => {
    expect((await call('admin', 'GET', '/api/settings/general')).status).toBe(200);
    expect((await call('mod', 'GET', '/api/settings/general')).status).toBe(200);
    expect((await call('watcher', 'GET', '/api/settings/general')).status).toBe(200);
    expect((await call(null, 'GET', '/api/settings/general')).status).toBe(401);
    expect((await call('watcher', 'PUT', '/api/settings/general', { bannerRotationSec: 12 })).status).toBe(403);

    const save = (bannerRotationSec: unknown) =>
      call('admin', 'PUT', '/api/settings/general', { bannerRotationSec });
    for (const bad of [-1, 1, 2, 61, 8.5, '8', null]) expect((await save(bad)).status).toBe(400);

    const off = await save(0);
    expect(off.status).toBe(200);
    expect(await off.json()).toEqual({ bannerRotationSec: 0 });

    const twelve = await save(12);
    expect(twelve.status).toBe(200);
    expect(await twelve.json()).toEqual({ bannerRotationSec: 12 });
    expect(await (await call('watcher', 'GET', '/api/settings/general')).json()).toEqual({
      bannerRotationSec: 12,
    });
  });

  it('falls back to the server Jellyfin API key when Jellyfin refuses a Moderator the full list', async () => {
    listUsers
      .mockRejectedValueOnce(new Error('Failed to list users (403)'))
      .mockResolvedValueOnce(Object.values(users));
    const res = await call('mod', 'GET', '/api/users');
    expect(res.status).toBe(200);
    const { users: list } = (await res.json()) as { users: { id: string }[] };
    expect(list.map((u) => u.id)).toEqual(['admin', 'mod', 'watcher']);
    expect(listUsers).toHaveBeenNthCalledWith(2, 'server-jf-key');
  });

  it('applies role changes to live sessions immediately', async () => {
    const setRole = (role: string) => call('admin', 'PATCH', '/api/users/watcher/role', { role });

    expect(await (await setRole('moderator')).json()).toMatchObject({ user: { role: 'moderator' } });
    expect((await call('watcher', 'GET', '/api/system/status')).status).toBe(200);
    expect((await call('watcher', 'POST', '/api/system/vpn/switch')).status).toBe(403);

    expect(await (await setRole('admin')).json()).toMatchObject({ user: { role: 'admin' } });
    expect((await call('watcher', 'POST', '/api/system/vpn/switch')).status).toBe(200);

    expect(await (await setRole('member')).json()).toMatchObject({ user: { role: 'member' } });
    expect((await call('watcher', 'GET', '/api/system/status')).status).toBe(403);
  });

  it('rejects changing your own role and unknown roles', async () => {
    const own = await call('admin', 'PATCH', '/api/users/ADMIN/role', { role: 'member' });
    expect(own.status).toBe(400);
    const unknown = await call('admin', 'PATCH', '/api/users/watcher/role', { role: 'owner' });
    expect(unknown.status).toBe(400);
    expect(users.admin.Policy?.IsAdministrator).toBe(true);
  });

  it('rejects deleting your own account, however the id is written', async () => {
    const id = '0f8fad5b-d9cb-469f-a165-70867728950e';
    const compact = id.replace(/-/g, '');
    const { sessionId } = sessions.create({
      userId: compact,
      username: 'Owner',
      isAdmin: true,
      jellyfinToken: 'tok-owner',
    });
    for (const own of [compact, id, id.toUpperCase()]) {
      const res = await fetch(`${base}/api/users/${own}`, {
        method: 'DELETE',
        headers: { Cookie: `${SESSION_COOKIE}=${sessionId}` },
      });
      expect(res.status).toBe(400);
    }
    expect(mutation).not.toHaveBeenCalled();
  });

  it('removes the saved profile and revokes sessions together with the account', async () => {
    const victimSid = sessions.create({
      userId: 'abc123',
      username: 'Victim',
      isAdmin: false,
      jellyfinToken: 'tok-victim',
    }).sessionId;
    profiles.setRole('abc123', 'moderator');
    expect((await call('admin', 'DELETE', '/api/users/ABC-123')).status).toBe(200);
    expect(mutation).toHaveBeenCalledWith('tok-admin', 'abc123');
    expect(profiles.getRole('abc123', false)).toBe('member');
    expect(sessions.get(victimSid)).toBeNull();
  });

  it('revokes user sessions when an admin resets their password', async () => {
    const watcherSid = cookies.watcher;
    expect(
      (await call('admin', 'POST', '/api/users/WATCHER/reset-password', { newPassword: 'newpassword' }))
        .status
    ).toBe(200);
    expect(sessions.get(watcherSid)).toBeNull();
  });

  it('validates profile preferences strictly and ignores AniList connection fields', async () => {
    await call('watcher', 'PATCH', '/api/users/me/profile', {
      role: 'moderator',
      accent: 'neon-invalid',
      defaultPlayer: 'vlc',
      preferredSubs: 'all',
      subtitleSize: 'giant',
      chatColor: 'red',
      displayName: 'x'.repeat(100),
      syncplayServer: 's'.repeat(300),
      autoPlay: 'yes',
      anilistConnected: true,
      anilistUsername: 'spoofed',
    });
    const prefs = profiles.getPrefs('watcher');
    expect(profiles.getRole('watcher', false)).toBe('member');
    expect(prefs.accent).toBe('white');
    expect(prefs.defaultPlayer).toBe('web');
    expect(prefs.preferredSubs).toBe('always-en');
    expect(prefs.subtitleSize).toBe('normal');
    expect(prefs.chatColor).toBe('#e4e4e7');
    expect(prefs.displayName).toBeUndefined();
    expect(prefs.syncplayServer).toBe('');
    expect(prefs.autoPlay).toBe(true);
    expect(prefs.anilistConnected).toBe(false);
    expect(prefs.anilistUsername).toBeUndefined();

    await call('watcher', 'PATCH', '/api/users/me/profile', {
      displayName: 'Mika',
      accent: 'sakura',
      chatColor: '#AABBCC',
      anilistThresholdPct: 75,
    });
    const valid = profiles.getPrefs('watcher');
    expect(valid.displayName).toBe('Mika');
    expect(valid.accent).toBe('sakura');
    expect(valid.chatColor).toBe('#aabbcc');
    expect('anilistThresholdPct' in valid).toBe(false);
  });

  it('includes Jellyfin watchThresholds in /api/auth/me and /api/auth/login responses', async () => {
    const meRes = await call('admin', 'GET', '/api/auth/me');
    expect(meRes.status).toBe(200);
    expect(await meRes.json()).toMatchObject({
      user: { id: 'admin' },
      watchThresholds: {
        minResumePct: 5,
        maxResumePct: 92,
        minResumeDurationSeconds: 300,
      },
    });

    const loginRes = await call(null, 'POST', '/api/auth/login', {
      username: 'watcher',
      password: 'secret',
    });
    expect(loginRes.status).toBe(200);
    expect(await loginRes.json()).toMatchObject({
      user: { id: 'watcher' },
      watchThresholds: {
        minResumePct: 5,
        maxResumePct: 92,
        minResumeDurationSeconds: 300,
      },
    });
  });

  it('syncs the session with Jellyfin when admin is removed outside the app', async () => {
    users.admin = { ...users.admin, Policy: { IsAdministrator: false } };
    const res = await call('admin', 'GET', '/api/auth/me');
    expect(await res.json()).toMatchObject({ user: { role: 'member' } });
    expect((await call('admin', 'POST', '/api/system/vpn/switch')).status).toBe(403);
  });

  it('requires authentication for user avatar proxy', async () => {
    expect((await call(null, 'GET', '/api/users/avatar/watcher')).status).toBe(401);
    const authed = await call('watcher', 'GET', '/api/users/avatar/watcher');
    expect(authed.status).toBe(200);
    expect(authed.headers.get('content-type')).toContain('image/png');
  });
});
