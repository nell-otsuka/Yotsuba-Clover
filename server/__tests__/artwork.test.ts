import fs from 'node:fs';
import http from 'node:http';
import { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import cookieParser from 'cookie-parser';
import express from 'express';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAuthMiddleware, SESSION_COOKIE } from '../middleware/auth.js';
import { createLibraryRoutes } from '../routes/libraryRoutes.js';
import { JellyfinClient } from '../services/jellyfinClient.js';
import { SeerrClient } from '../services/seerrClient.js';
import { CatalogStore } from '../store/catalogStore.js';
import { SessionStore } from '../store/sessionStore.js';
import { UserProfileStore } from '../store/userProfileStore.js';

describe('JellyfinClient artwork management', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('deletes old leftover backdrops after downloading a new backdrop so only the new one remains', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        Response.json([{ ImageType: 'Backdrop', ImageIndex: 0, ImageTag: 'old-tag' }])
      )
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(
        Response.json([
          { ImageType: 'Backdrop', ImageIndex: 0, ImageTag: 'old-tag' },
          { ImageType: 'Backdrop', ImageIndex: 1, ImageTag: 'new-tag' },
        ])
      )
      .mockResolvedValueOnce(new Response(null, { status: 204 }));

    const client = new JellyfinClient('http://127.0.0.1:8096');
    await client.downloadRemoteImage(
      'admin-tok',
      'item-1',
      'Backdrop',
      'TheMovieDb',
      'https://image.tmdb.org/t/p/original/new.jpg'
    );

    expect(fetchSpy).toHaveBeenCalledTimes(4);
    expect(String(fetchSpy.mock.calls[1][0])).toContain('/Items/item-1/RemoteImages/Download?');
    expect(String(fetchSpy.mock.calls[3][0])).toBe(
      'http://127.0.0.1:8096/Items/item-1/Images/Backdrop/0'
    );
    expect(fetchSpy.mock.calls[3][1]?.method).toBe('DELETE');
  });

  it('uploads Primary image directly without backdrop reordering', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(null, { status: 204 }));

    const client = new JellyfinClient('http://127.0.0.1:8096');
    await client.uploadItemImage('admin-tok', 'item-1', 'Primary', 'YWJj', 'image/png');

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url, init] = fetchSpy.mock.calls[0];
    expect(url).toBe('http://127.0.0.1:8096/Items/item-1/Images/Primary');
    expect(init?.method).toBe('POST');
    expect(init?.body).toBe('YWJj');
  });
});

describe('artwork library routes permissions', () => {
  let dir: string;
  let server: http.Server;
  let base: string;
  let adminCookie: string;
  let memberCookie: string;
  const downloadRemoteImage = vi.fn().mockResolvedValue(undefined);

  beforeEach(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yotsuba-artwork-'));
    const sessions = new SessionStore(dir);
    const profiles = new UserProfileStore(dir, { syncplayServer: '' });
    const catalog = new CatalogStore(dir);
    adminCookie = sessions.create({
      userId: 'admin',
      username: 'admin',
      isAdmin: true,
      jellyfinToken: 'tok-admin',
    }).sessionId;
    memberCookie = sessions.create({
      userId: 'member',
      username: 'member',
      isAdmin: false,
      jellyfinToken: 'tok-member',
    }).sessionId;

    const jellyfin = {
      getRemoteImages: vi.fn().mockResolvedValue({
        Images: [
          {
            ProviderName: 'TheMovieDb',
            Url: 'https://image.tmdb.org/t/p/original/a.jpg',
            ThumbnailUrl: 'https://image.tmdb.org/t/p/w500/a.jpg',
            Width: 2000,
            Height: 3000,
            Language: 'en',
          },
        ],
        Providers: ['TheMovieDb'],
      }),
      downloadRemoteImage,
      getItem: vi.fn().mockResolvedValue({
        Id: 'item-1',
        Name: 'Twin Peaks',
        Type: 'Series',
        ImageTags: { Primary: 'tag-p' },
        BackdropImageTags: ['tag-b'],
      }),
    } as unknown as JellyfinClient;

    const seerr = {} as unknown as SeerrClient;
    const { requireAuth, requireAdmin } = createAuthMiddleware(sessions, profiles);
    const app = express();
    app.use(express.json({ limit: '8mb' }));
    app.use(cookieParser());
    app.use('/api/library', createLibraryRoutes({ jellyfin, catalog, seerr, requireAuth, requireAdmin }));
    server = app.listen(0);
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterEach(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    fs.rmSync(dir, { recursive: true, force: true });
    downloadRemoteImage.mockClear();
  });

  it('blocks non-admin users from reading or changing artwork', async () => {
    const getRes = await fetch(`${base}/api/library/item-1/remote-images?type=Primary`, {
      headers: { Cookie: `${SESSION_COOKIE}=${memberCookie}` },
    });
    expect(getRes.status).toBe(403);

    const postRes = await fetch(`${base}/api/library/item-1/images`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: `${SESSION_COOKIE}=${memberCookie}`,
      },
      body: JSON.stringify({
        type: 'Primary',
        imageUrl: 'https://image.tmdb.org/t/p/original/a.jpg',
        providerName: 'TheMovieDb',
      }),
    });
    expect(postRes.status).toBe(403);
  });

  it('lets admins list remote images and apply one with cache-busted URLs returned', async () => {
    const getRes = await fetch(`${base}/api/library/item-1/remote-images?type=Primary`, {
      headers: { Cookie: `${SESSION_COOKIE}=${adminCookie}` },
    });
    expect(getRes.status).toBe(200);
    const list = (await getRes.json()) as { images: { provider: string }[]; providers: string[] };
    expect(list.providers).toEqual(['TheMovieDb']);
    expect(list.images).toHaveLength(1);

    const postRes = await fetch(`${base}/api/library/item-1/images`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: `${SESSION_COOKIE}=${adminCookie}`,
      },
      body: JSON.stringify({
        type: 'Primary',
        imageUrl: 'https://image.tmdb.org/t/p/original/a.jpg',
        providerName: 'TheMovieDb',
      }),
    });
    expect(postRes.status).toBe(200);
    const updated = (await postRes.json()) as { poster: string; backdrop: string };
    expect(updated.poster).toContain('tag=tag-p');
    expect(updated.backdrop).toContain('tag=tag-b');
    expect(downloadRemoteImage).toHaveBeenCalledTimes(1);
  });
});
