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
import { keepTitle } from '../services/keptTitle.js';
import { SeerrClient } from '../services/seerrClient.js';
import { ArtworkStore } from '../store/artworkStore.js';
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
  const uploadItemImage = vi.fn().mockResolvedValue(undefined);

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
      uploadItemImage,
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
    uploadItemImage.mockClear();
  });

  it('blocks non-admin users from reading or changing artwork', async () => {
    const getRes = await fetch(`${base}/api/library/item-1/remote-images?type=Primary`, {
      headers: { Cookie: `${SESSION_COOKIE}=${memberCookie}` },
    });
    expect(getRes.status).toBe(403);

    const postRes = await fetch(`${base}/api/library/artwork`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: `${SESSION_COOKIE}=${memberCookie}`,
      },
      body: JSON.stringify({
        tmdbId: 0,
        mediaType: 'tv',
        jellyfinId: 'item-1',
        type: 'Primary',
        dataUrl: 'data:image/png;base64,iVBORw0KGgo=',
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

    const postRes = await fetch(`${base}/api/library/artwork`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: `${SESSION_COOKIE}=${adminCookie}`,
      },
      body: JSON.stringify({
        tmdbId: 0,
        mediaType: 'tv',
        jellyfinId: 'item-1',
        type: 'Primary',
        dataUrl: 'data:image/png;base64,iVBORw0KGgo=',
      }),
    });
    expect(postRes.status).toBe(200);
    const updated = (await postRes.json()) as { poster: string; backdrop: string };
    expect(updated.poster).toContain('tag=tag-p');
    expect(updated.backdrop).toContain('tag=tag-b');
    expect(uploadItemImage).toHaveBeenCalledTimes(1);
  });
});

describe('persistent custom artwork for library titles', () => {
  let dir: string;
  let server: http.Server;
  let base: string;
  let adminCookie: string;
  let artwork: ArtworkStore;
  let catalog: CatalogStore;

  beforeEach(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yotsuba-custom-art-'));
    const sessions = new SessionStore(dir);
    const profiles = new UserProfileStore(dir, { syncplayServer: '' });
    catalog = new CatalogStore(dir);
    artwork = new ArtworkStore(dir);
    adminCookie = sessions.create({
      userId: 'admin',
      username: 'admin',
      isAdmin: true,
      jellyfinToken: 'tok-admin',
    }).sessionId;

    catalog.upsert({
      id: 'tmdb-tv-211089',
      tmdbId: 211089,
      category: 'anime',
      format: 'anime-series',
      title: 'The Apothecary Diaries',
      year: '2023',
      rating: 8.7,
      poster: 'https://image.tmdb.org/t/p/w500/orig.jpg',
      backdrop: 'https://image.tmdb.org/t/p/w1280/orig-bg.jpg',
      overview: '',
      genres: ['Animation'],
      runtimeMin: 24,
      releaseStatus: 'Releasing',
      studio: 'OLM',
    });

    const jellyfin = {
      remoteSearch: vi.fn().mockResolvedValue([
        { ImageUrl: 'https://s4.anilist.co/cover.jpg', SearchProviderName: 'AniList' },
      ]),
      uploadItemImage: vi.fn().mockResolvedValue(undefined),
      getItem: vi.fn().mockResolvedValue(null),
    } as unknown as JellyfinClient;

    const seerr = {
      getArtworkOptions: vi.fn().mockResolvedValue([
        {
          url: 'https://image.tmdb.org/t/p/original/s1.jpg',
          thumbnailUrl: 'https://image.tmdb.org/t/p/w500/s1.jpg',
          provider: 'TheMovieDb',
          width: 0,
          height: 0,
          language: '',
          rating: 0,
        },
      ]),
      getMediaDetail: vi.fn().mockResolvedValue({
        poster: 'https://image.tmdb.org/t/p/w500/fallback.jpg',
        backdrop: 'https://image.tmdb.org/t/p/w1280/fallback-bg.jpg',
      }),
    } as unknown as SeerrClient;

    const { requireAuth, requireAdmin } = createAuthMiddleware(sessions, profiles);
    const app = express();
    app.use(express.json({ limit: '8mb' }));
    app.use(cookieParser());
    app.use(
      '/api/library',
      createLibraryRoutes({ jellyfin, catalog, artwork, seerr, requireAuth, requireAdmin })
    );
    server = app.listen(0);
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterEach(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('lists remote candidates, saves uploaded artwork for a Not Installed title, serves it, and reports exact bytes', async () => {
    const listRes = await fetch(
      `${base}/api/library/tmdb/tv/211089/remote-images?type=Primary&title=Apothecary`,
      { headers: { Cookie: `${SESSION_COOKIE}=${adminCookie}` } }
    );
    expect(listRes.status).toBe(200);
    const list = (await listRes.json()) as { images: { provider: string }[]; providers: string[] };
    expect(list.providers).toEqual(['TheMovieDb', 'AniList']);

    const pngBytes = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
    const dataUrl = `data:image/png;base64,${pngBytes.toString('base64')}`;

    const applyRes = await fetch(`${base}/api/library/artwork`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: `${SESSION_COOKIE}=${adminCookie}`,
      },
      body: JSON.stringify({
        tmdbId: 211089,
        mediaType: 'tv',
        type: 'Primary',
        dataUrl,
      }),
    });
    expect(applyRes.status).toBe(200);
    const applied = (await applyRes.json()) as {
      poster: string;
      backdrop: string;
      artworkBytes: number;
    };
    expect(applied.poster).toContain('/api/library/custom-artwork/tv/211089/Primary?v=');
    expect(applied.artworkBytes).toBe(pngBytes.length);

    const imgRes = await fetch(`${base}${applied.poster}`);
    expect(imgRes.status).toBe(200);
    expect(imgRes.headers.get('content-type')).toContain('image/png');
    const servedBuf = Buffer.from(await imgRes.arrayBuffer());
    expect(servedBuf.equals(pngBytes)).toBe(true);

    // Deleting a downloaded title preserves the custom artwork in Library
    const kept = await keepTitle(
      catalog,
      {
        getMediaDetail: vi.fn().mockResolvedValue({
          poster: 'https://image.tmdb.org/t/p/w500/default.jpg',
          backdrop: 'https://image.tmdb.org/t/p/w1280/default-bg.jpg',
        }),
      } as unknown as SeerrClient,
      {
        id: 'tmdb-tv-211089',
        tmdbId: 211089,
        category: 'anime',
        format: 'anime-series',
        title: 'The Apothecary Diaries',
        year: '2023',
        rating: 8.7,
        overview: '',
        genres: ['Animation'],
        runtimeMin: 24,
        releaseStatus: 'Releasing',
        studio: 'OLM',
      },
      artwork
    );
    expect(kept.poster).toContain('/api/library/custom-artwork/tv/211089/Primary?v=');
    expect(kept.artworkBytes).toBe(pngBytes.length);

    // Removing the title completely from the catalog cleans up its artwork files on disk
    const delRes = await fetch(`${base}/api/library/catalog/tmdb-tv-211089`, {
      method: 'DELETE',
      headers: { Cookie: `${SESSION_COOKIE}=${adminCookie}` },
    });
    expect(delRes.status).toBe(200);
    expect(artwork.get('tv', 211089)).toBeNull();
    expect(artwork.readFile('tv', 211089, 'Primary')).toBeNull();
  });

  it('persists syncedJellyfinId across reloads, clears it on overwrite, and only re-uploads on ID change', async () => {
    const pngA = Buffer.from('89504e470d0a1a0a0000000d4948445201', 'hex');
    const pngB = Buffer.from('89504e470d0a1a0a0000000d4948445202', 'hex');
    artwork.saveBuffer('movie', 4242, 'Primary', pngA, 'image/png');
    expect(artwork.readFile('movie', 4242, 'Primary')?.syncedJellyfinId).toBeUndefined();

    expect(artwork.markSynced('movie', 4242, 'Primary', 'jf-old')).toBe(true);
    const reloaded = new ArtworkStore(dir);
    expect(reloaded.readFile('movie', 4242, 'Primary')?.syncedJellyfinId).toBe('jf-old');

    // Overwriting artwork clears syncedJellyfinId so next sync uploads the new image
    reloaded.saveBuffer('movie', 4242, 'Primary', pngB, 'image/png');
    expect(reloaded.readFile('movie', 4242, 'Primary')?.syncedJellyfinId).toBeUndefined();
    expect(new ArtworkStore(dir).readFile('movie', 4242, 'Primary')?.syncedJellyfinId).toBeUndefined();

    const uploadItemImage = vi.fn().mockResolvedValue(undefined);
    let currentJfId = 'jf-1';
    const makeApp = (store: ArtworkStore) => {
      const app = express();
      app.use(
        '/api/library',
        createLibraryRoutes({
          jellyfin: {
            getUserViews: async () => [{ Id: 'v1', Name: 'Movies', CollectionType: 'movies' }],
            getResumeItems: async () => [],
            getLibraryItems: async () => [
              {
                Id: currentJfId,
                Name: 'Test Movie',
                Type: 'Movie',
                ProviderIds: { Tmdb: '4242' },
              },
            ],
            getLibraryEpisodes: async () => [],
            uploadItemImage,
          } as unknown as JellyfinClient,
          catalog: new CatalogStore(dir),
          artwork: store,
          seerr: {} as SeerrClient,
          requireAuth: (req, _res, next) => {
            (req as unknown as { session: object }).session = {
              userId: 'admin',
              jellyfinToken: 'tok-admin',
              isAdmin: true,
            };
            next();
          },
          requireAdmin: (_req, _res, next) => next(),
        })
      );
      return app;
    };

    const hitLibrary = async (app: express.Express) => {
      const srv = app.listen(0, '127.0.0.1');
      await new Promise<void>((resolve) => srv.once('listening', resolve));
      try {
        const port = (srv.address() as AddressInfo).port;
        const res = await fetch(`http://127.0.0.1:${port}/api/library`);
        expect(res.status).toBe(200);
        await new Promise((resolve) => setTimeout(resolve, 25));
      } finally {
        await new Promise<void>((resolve) => srv.close(() => resolve()));
      }
    };

    // First sync uploads once and persists jf-1
    await hitLibrary(makeApp(new ArtworkStore(dir)));
    expect(uploadItemImage).toHaveBeenCalledTimes(1);
    expect(uploadItemImage).toHaveBeenCalledWith(
      'tok-admin',
      'jf-1',
      'Primary',
      pngB.toString('base64'),
      'image/png'
    );
    expect(new ArtworkStore(dir).readFile('movie', 4242, 'Primary')?.syncedJellyfinId).toBe('jf-1');

    // Fresh router instance (simulated restart) does not re-upload for jf-1
    await hitLibrary(makeApp(new ArtworkStore(dir)));
    expect(uploadItemImage).toHaveBeenCalledTimes(1);

    // Replacing the movie changes its Jellyfin ID and triggers a single re-upload
    currentJfId = 'jf-2';
    await hitLibrary(makeApp(new ArtworkStore(dir)));
    expect(uploadItemImage).toHaveBeenCalledTimes(2);
    expect(uploadItemImage).toHaveBeenLastCalledWith(
      'tok-admin',
      'jf-2',
      'Primary',
      pngB.toString('base64'),
      'image/png'
    );
    expect(new ArtworkStore(dir).readFile('movie', 4242, 'Primary')?.syncedJellyfinId).toBe('jf-2');
  });
});
