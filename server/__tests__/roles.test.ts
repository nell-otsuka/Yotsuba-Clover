import fs from 'node:fs';
import http from 'node:http';
import { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import cookieParser from 'cookie-parser';
import express from 'express';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAnimeRoutes } from '../routes/animeRoutes.js';
import type { AnimeSeries } from '../services/animeSeries.js';
import type { AnimeIds } from '../services/animeIds.js';
import { createAuthMiddleware, SESSION_COOKIE } from '../middleware/auth.js';
import { createAuthRoutes } from '../routes/authRoutes.js';
import { createDiscoverRoutes } from '../routes/discoverRoutes.js';
import { createDownloadsRoutes } from '../routes/downloadsRoutes.js';
import { createSettingsRoutes } from '../routes/settingsRoutes.js';
import type { AnimeDiscover } from '../services/animeDiscover.js';
import { listCollections } from '../services/collections.js';
import { ServiceSetup } from '../services/serviceSetup.js';
import { createSystemRoutes } from '../routes/systemRoutes.js';
import { createUserRoutes } from '../routes/userRoutes.js';
import { ArrClient } from '../services/arrClient.js';
import { DownloadRemover } from '../services/downloadRemover.js';
import { ArrTitles } from '../services/downloads/arrTitles.js';
import { AlreadyRunningError, DownloadManager } from '../services/downloads/downloadManager.js';
import { DownloadOverviewReader } from '../services/downloads/downloadOverview.js';
import { JellyfinClient, JellyfinError } from '../services/jellyfinClient.js';
import { LibraryManager } from '../services/libraryManager.js';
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
  const uploadAvatar = vi.fn();
  let avatarType: string;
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
    uploadAvatar.mockReset().mockResolvedValue(undefined);
    avatarType = 'image/png';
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
      uploadAvatar,
      resetPassword: mutation,
      refreshLibrary: mutation,
      fetchAvatarStream: async () =>
        new Response(Buffer.from('avatar'), {
          status: 200,
          headers: { 'content-type': avatarType },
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
    app.use(express.json({ limit: '10mb' }));
    app.use(cookieParser());
    const readHost = async () => ({
      services: [],
      categories: [],
      collections: [],
      subtitleLanguage: { code: 'en', name: 'English', codes: [] },
      setupDone: true,
    });
    app.use('/api/auth', createAuthRoutes({ jellyfin, sessions, profiles, keyLoader, readHost }));
    app.use('/api/users', createUserRoutes({ jellyfin, sessions, profiles, keyLoader, ...guards }));
    app.use('/api/anime', createAnimeRoutes({
      jellyfin: { getUserViews: async () => [] } as unknown as JellyfinClient,
      animeIds: { load: async () => undefined } as unknown as AnimeIds,
      animeSeries: {} as AnimeSeries,
      links: { get: () => null, pick: mutation },
      library: { listRecommended: async () => [] }, seerr: { search: async () => ({ items: [], page: 1, totalPages: 1 }) as never },
      getLibraryUses: () => ({}),
      ...guards,
    }));
    app.use('/api/discover', createDiscoverRoutes({
        seerr,
        anime: { list: async () => ({ items: [], page: 1, totalPages: 1 }) } as unknown as AnimeDiscover,
        animeIds: { load: async () => {}, has: () => false },
        ...guards,
      }));
    app.use(
      '/api/downloads',
      createDownloadsRoutes({
        upcoming: { list: async () => [], change: mutation },
        manager: {
          searchReleases: async () => ({ releases: [] }),
          list: () => [{ id: 'd1' }],
          start: async (...args: [unknown, number, unknown, { replace: boolean }]) => {
            if (args[1] === 1 && !args[3].replace) throw new AlreadyRunningError();
            return mutation(...args);
          },
          episodesOf: () => null,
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
        remover: { deleteTitle: mutation, deleteEpisodes: mutation } as unknown as DownloadRemover,
        titles: { findExisting: mutation } as unknown as ArrTitles,
        catalog: new CatalogStore(dir),
        seerr,
        ...guards,
      })
    );
    app.use(
      '/api/settings',
      createSettingsRoutes({
        settings: new ServerSettingsStore(dir),
        libraries: { list: async () => [], isScanning: async () => false } as unknown as LibraryManager,
        bazarr: {
          getOpenSubtitles: async () => ({ username: null, loginFailed: false }),
          saveOpenSubtitles: mutation,
          removeOpenSubtitles: mutation,
        },
        services: {
          isService: () => true,
          list: async () => [],
          find: async () => [],
          save: mutation,
          remove: mutation,
        } as unknown as ServiceSetup,
        getOpenSubtitlesApiKey: () => '',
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
    '/api/system/status',
  ])('lets Admins and Moderators read %s but not Watchers', async (url) => {
    expect((await call('admin', 'GET', url)).status).toBe(200);
    expect((await call('mod', 'GET', url)).status).toBe(200);
    expect((await call('watcher', 'GET', url)).status).toBe(403);
    expect((await call(null, 'GET', url)).status).toBe(401);
  });

  it('lets only Admins search for releases', async () => {
    const url = '/api/downloads/releases?tmdbId=1&format=movie&title=Alien';
    expect((await call('admin', 'GET', url)).status).toBe(200);
    expect((await call('mod', 'GET', url)).status).toBe(403);
    expect((await call('watcher', 'GET', url)).status).toBe(403);
  });

  it('takes only real pictures under 5 MB as a profile picture', async () => {
    const png = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
    const upload = async (bytes: Buffer) => {
      const res = await fetch(`${base}/api/users/me/avatar`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: `${SESSION_COOKIE}=${cookies.watcher}` },
        body: JSON.stringify({ dataUrl: `data:image/jpeg;base64,${bytes.toString('base64')}` }),
      });
      return res.status;
    };
    expect(await upload(Buffer.from('<svg onload="x">'))).toBe(400);
    expect(await upload(Buffer.concat([png, Buffer.alloc(5 * 1024 * 1024)]))).toBe(400);
    expect(uploadAvatar).not.toHaveBeenCalled();

    expect(await upload(png)).toBe(200);
    expect(uploadAvatar).toHaveBeenCalledWith('watcher', 'tok-watcher', png.toString('base64'), 'image/png');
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
    ['POST', '/api/system/vpn/switch'],
    ['POST', '/api/system/jellyfin/scan'],
    ['POST', '/api/system/prowlarr/sync'],
    ['PUT', '/api/anime/1/link'],
    ['PUT', '/api/settings/general'],
    ['PUT', '/api/settings/subtitles'],
    ['DELETE', '/api/settings/subtitles'],
    ['PUT', '/api/settings/services/sonarr'],
    ['DELETE', '/api/settings/services/sonarr'],
  ])('blocks Moderators from %s %s', async (method, url) => {
    expect((await call('mod', method, url, { role: 'admin' })).status).toBe(403);
    expect(mutation).not.toHaveBeenCalled();
  });

  it.each([
    '/api/anime/report',
    '/api/settings/subtitles',
    '/api/settings/services',
    '/api/settings/services/found',
  ])('shows %s to Admins only', async (url) => {
    expect((await call('admin', 'GET', url)).status).toBe(200);
    expect((await call('mod', 'GET', url)).status).toBe(403);
    expect((await call('watcher', 'GET', url)).status).toBe(403);
    expect((await call(null, 'GET', url)).status).toBe(401);
  });

  it('asks before it replaces a running download', async () => {
    const picks = [{ releaseId: 'abc' }];
    const start = (body: object) =>
      call('admin', 'POST', '/api/downloads', { tmdbId: 5, format: 'tv', season: 1, ...body });
    expect((await start({ picks })).status).toBe(409);
    expect(mutation).not.toHaveBeenCalled();
    expect((await start({ replace: true, picks })).status).toBe(200);
    expect(mutation).toHaveBeenLastCalledWith(
      expect.objectContaining({ tmdbId: 5 }),
      1,
      [{ releaseId: 'abc', episodes: null }],
      expect.objectContaining({ replacing: false, replace: true })
    );
    expect((await start({ season: 2, picks })).status).toBe(200);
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

    expect((await call('admin', 'GET', '/api/settings/choices')).status).toBe(200);
    expect((await call('watcher', 'GET', '/api/settings/choices')).status).toBe(403);

    const save = (bannerRotationSec: unknown) =>
      call('admin', 'PUT', '/api/settings/general', { bannerRotationSec });
    for (const bad of [-1, 1, 2, 61, 8.5, '8', null]) expect((await save(bad)).status).toBe(400);

    const off = await save(0);
    expect(off.status).toBe(200);
    expect(await off.json()).toMatchObject({ bannerRotationSec: 0, keepSeeding: false });

    const twelve = await save(12);
    expect(twelve.status).toBe(200);
    expect(await twelve.json()).toMatchObject({ bannerRotationSec: 12, keepSeeding: false });
    expect(await (await call('watcher', 'GET', '/api/settings/general')).json()).toMatchObject({
      bannerRotationSec: 12,
      keepSeeding: false,
    });
  });

  it('only tells full admins who sees which collection', async () => {
    const [movies] = listCollections(null, ['movies'], '');
    const collections = [movies, { ...movies, id: 'private', shownTo: ['someone'] }];
    const saved = await call('admin', 'PUT', '/api/settings/general', { collections });
    expect(await saved.json()).toMatchObject({ collections });
    for (const role of ['mod', 'watcher'] as const) {
      const seen = await (await call(role, 'GET', '/api/settings/general')).json();
      expect(seen).toMatchObject({ collections: null });
    }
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

  it('shows saved watch party rooms only to the person who saved them', async () => {
    const savedSyncplayRooms = [{ server: 'sync.example.com:8999', name: 'Room', password: 'made-up' }];
    for (const id of ['admin', 'mod']) profiles.updatePrefs(id, { savedSyncplayRooms, lastSyncplayRoom: 'Room' });
    listUsers.mockResolvedValueOnce(Object.values(users));
    const { users: list } = (await (await call('mod', 'GET', '/api/users')).json()) as { users: Record<string, unknown>[] };
    expect(list.find((u) => u.id === 'admin')).not.toHaveProperty('savedSyncplayRooms');
    expect(list.find((u) => u.id === 'admin')).not.toHaveProperty('lastSyncplayRoom');
    expect(list.find((u) => u.id === 'mod')).toMatchObject({ savedSyncplayRooms });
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
    expect(prefs.preferredSubs).toBe('on');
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

  it('only passes on profile pictures that cannot run scripts', async () => {
    const read = async (type: string) => {
      avatarType = type;
      return (await call('watcher', 'GET', '/api/users/avatar/admin')).status;
    };
    for (const type of ['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/avif; q=1']) {
      expect(await read(type), type).toBe(200);
    }
    for (const type of ['image/svg+xml', 'text/html; charset=utf-8', 'image/pngx', 'application/xml']) {
      expect(await read(type), type).toBe(404);
    }
  });

  it('requires authentication for user avatar proxy', async () => {
    expect((await call(null, 'GET', '/api/users/avatar/watcher')).status).toBe(401);
    const authed = await call('watcher', 'GET', '/api/users/avatar/watcher');
    expect(authed.status).toBe(200);
    expect(authed.headers.get('content-type')).toContain('image/png');
  });

  it('rejects PATCH /api/users/me/profile with 401 before saving prefs when Jellyfin rejects the session', async () => {
    const revDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yotsuba-profile-auth-'));
    let srv: http.Server | undefined;
    try {
      const localSessions = new SessionStore(revDir);
      const localProfiles = new UserProfileStore(revDir, { syncplayServer: '' });
      const { sessionId } = localSessions.create({
        userId: 'u1',
        username: 'Mika',
        isAdmin: false,
        jellyfinToken: 'tok-expired',
      });
      const localJellyfin = {
        getUser: vi.fn().mockRejectedValue(new JellyfinError('Unauthorized', 401)),
      } as unknown as JellyfinClient;
      const guards = createAuthMiddleware(localSessions, localProfiles);
      const app = express();
      app.use(express.json());
      app.use(cookieParser());
      app.use(
        '/api/users',
        createUserRoutes({ jellyfin: localJellyfin, sessions: localSessions, profiles: localProfiles, ...guards })
      );
      srv = app.listen(0, '127.0.0.1');
      await new Promise((resolve) => srv!.once('listening', resolve));
      const port = (srv.address() as AddressInfo).port;

      const res = await fetch(`http://127.0.0.1:${port}/api/users/me/profile`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Cookie: `${SESSION_COOKIE}=${sessionId}`,
        },
        body: JSON.stringify({ accent: 'sakura', displayName: 'ShouldNotSave' }),
      });
      expect(res.status).toBe(401);
      expect(res.headers.get('set-cookie')).toContain(`${SESSION_COOKIE}=;`);
      expect(localSessions.get(sessionId)).toBeNull();
      expect(localProfiles.getPrefs('u1').accent).toBe('white');
      expect(localProfiles.getPrefs('u1').displayName).toBeUndefined();
    } finally {
      if (srv) {
        srv.closeAllConnections();
        await new Promise((resolve) => srv!.close(resolve));
      }
      fs.rmSync(revDir, { recursive: true, force: true });
    }
  });

  it('awaits keyLoader.ensureKeys() in GET /api/users moderator fallback when cached key is missing', async () => {
    const modDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yotsuba-mod-keys-'));
    let srv: http.Server | undefined;
    try {
      const localSessions = new SessionStore(modDir);
      const localProfiles = new UserProfileStore(modDir, { syncplayServer: '' });
      localProfiles.setRole('mod1', 'moderator');
      const { sessionId } = localSessions.create({
        userId: 'mod1',
        username: 'Mod',
        isAdmin: false,
        jellyfinToken: 'tok-mod',
      });
      const localListUsers = vi
        .fn()
        .mockRejectedValueOnce(new Error('Forbidden (403)'))
        .mockResolvedValueOnce([users.admin, users.mod]);
      const localKeyLoader = {
        getKeys: vi.fn(() => ({ jellyfin: '' })),
        ensureKeys: vi.fn(async () => ({ jellyfin: 'loaded-jf-key' })),
      } as unknown as ServiceKeyLoader;
      const guards = createAuthMiddleware(localSessions, localProfiles);
      const app = express();
      app.use(express.json());
      app.use(cookieParser());
      app.use(
        '/api/users',
        createUserRoutes({
          jellyfin: { listUsers: localListUsers } as unknown as JellyfinClient,
          sessions: localSessions,
          profiles: localProfiles,
          keyLoader: localKeyLoader,
          ...guards,
        })
      );
      srv = app.listen(0, '127.0.0.1');
      await new Promise((resolve) => srv!.once('listening', resolve));
      const port = (srv.address() as AddressInfo).port;

      const res = await fetch(`http://127.0.0.1:${port}/api/users`, {
        headers: { Cookie: `${SESSION_COOKIE}=${sessionId}` },
      });
      expect(res.status).toBe(200);
      expect(localKeyLoader.ensureKeys).toHaveBeenCalledTimes(1);
      expect(localListUsers).toHaveBeenNthCalledWith(2, 'loaded-jf-key');
    } finally {
      if (srv) {
        srv.closeAllConnections();
        await new Promise((resolve) => srv!.close(resolve));
      }
      fs.rmSync(modDir, { recursive: true, force: true });
    }
  });
});

describe('createAuthMiddleware session revalidation', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  async function withAuthApp(
    jellyfin: JellyfinClient,
    fn: (ctx: {
      base: string;
      sessions: SessionStore;
      profiles: UserProfileStore;
    }) => Promise<void>,
    setup?: (sessions: SessionStore, profiles: UserProfileStore) => void
  ) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yotsuba-auth-reval-'));
    const sessions = new SessionStore(dir);
    const profiles = new UserProfileStore(dir, { syncplayServer: '' });
    setup?.(sessions, profiles);
    const guards = createAuthMiddleware(sessions, profiles, jellyfin);
    const app = express();
    app.use(cookieParser());
    app.get('/auth', guards.requireAuth, (req, res) => {
      res.json({ isAdmin: (req as { session?: { isAdmin?: boolean } }).session?.isAdmin });
    });
    app.get('/admin', guards.requireAdmin, (_req, res) => res.json({ ok: true }));
    app.get('/mod', guards.requireAdminOrMod, (_req, res) => res.json({ ok: true }));
    app.use((err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
      res.status(500).json({ error: err.message });
    });
    const srv = app.listen(0, '127.0.0.1');
    await new Promise((resolve) => srv.once('listening', resolve));
    const base = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
    try {
      await fn({ base, sessions, profiles });
    } finally {
      srv.closeAllConnections();
      await new Promise((resolve) => srv.close(resolve));
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }

  it('revalidates sessions in requireAuth after 60s TTL and syncs admin flag', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const getUser = vi.fn().mockResolvedValue({
      Id: 'u1',
      Name: 'User',
      Policy: { IsAdministrator: true },
    });
    await withAuthApp({ getUser } as unknown as JellyfinClient, async ({ base, sessions }) => {
      const created = sessions.create({
        userId: 'u1',
        username: 'User',
        isAdmin: false,
        jellyfinToken: 'tok-1',
      });
      const headers = { Cookie: `${SESSION_COOKIE}=${created.sessionId}` };

      // Within 60s of login, skips Jellyfin revalidation
      const r1 = await fetch(`${base}/auth`, { headers });
      expect(r1.status).toBe(200);
      expect(await r1.json()).toEqual({ isAdmin: false });
      expect(getUser).toHaveBeenCalledTimes(0);

      // Past 60s, revalidates and updates isAdmin flag
      vi.setSystemTime(Date.now() + 61_000);
      const r2 = await fetch(`${base}/auth`, { headers });
      expect(r2.status).toBe(200);
      expect(await r2.json()).toEqual({ isAdmin: true });
      expect(getUser).toHaveBeenCalledTimes(1);
      expect(sessions.get(created.sessionId)?.isAdmin).toBe(true);

      // Subsequent request within 60s uses TTL cache
      const r3 = await fetch(`${base}/admin`, { headers });
      expect(r3.status).toBe(200);
      expect(getUser).toHaveBeenCalledTimes(1);
    });
  });

  it('revokes session safely, clears cookie, and returns 401 on Jellyfin 401/403/404 even if revoke throws', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    for (const status of [401, 403, 404]) {
      const getUser = vi.fn().mockRejectedValue(new JellyfinError(`Rejected ${status}`, status));
      await withAuthApp({ getUser } as unknown as JellyfinClient, async ({ base, sessions }) => {
        const created = sessions.create({
          userId: 'u1',
          username: 'User',
          isAdmin: false,
          jellyfinToken: 'tok-1',
        });
        vi.spyOn(sessions, 'revoke').mockImplementationOnce(() => {
          throw new Error('EPERM: disk write failed');
        });
        vi.setSystemTime(Date.now() + 61_000);

        const res = await fetch(`${base}/auth`, {
          headers: { Cookie: `${SESSION_COOKIE}=${created.sessionId}` },
        });
        expect(res.status).toBe(401);
        expect(res.headers.get('set-cookie')).toContain(`${SESSION_COOKIE}=;`);
        expect(sessions.revoke).toHaveBeenCalledWith(created.sessionId);
      });
    }
  });

  it('forwards unexpected middleware errors to next(err) without hanging', async () => {
    await withAuthApp({} as unknown as JellyfinClient, async ({ base, sessions }) => {
      vi.spyOn(sessions, 'get').mockImplementationOnce(() => {
        throw new Error('boom');
      });
      const res = await fetch(`${base}/mod`, {
        headers: { Cookie: `${SESSION_COOKIE}=any` },
      });
      expect(res.status).toBe(500);
      expect(await res.json()).toEqual({ error: 'boom' });
    });
  });
});
