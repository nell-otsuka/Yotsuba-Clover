import dns from 'node:dns';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import net, { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import cookieParser from 'cookie-parser';
import express from 'express';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAuthMiddleware, SESSION_COOKIE } from '../middleware/auth.js';
import {
  createLibraryRoutes,
  createSafeImageLookup,
  fetchImageBuffer,
  isBlockedRemoteImageIp,
} from '../routes/libraryRoutes.js';
import { JellyfinClient } from '../services/jellyfinClient.js';
import { keepTitle } from '../services/keptTitle.js';
import { parseDataUrlImage } from '../services/remoteArtwork.js';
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
  let jellyfin: JellyfinClient;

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

    jellyfin = {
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
          { ProviderName: 'TheMovieDb', Url: 'https://image.tmdb.org/t/p/original/b.jpg' },
          { ProviderName: 'TheMovieDb', Url: 'https://image.tmdb.org/t/p/original/c.jpg', Language: '' },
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
      fetchItemImage: vi.fn().mockResolvedValue(
        new Response(Buffer.from('img-bytes'), {
          status: 200,
          headers: { 'content-type': 'image/jpeg' },
        })
      ),
    } as unknown as JellyfinClient;

    const seerr = {} as unknown as SeerrClient;
    const { requireAuth, requireAdmin } = createAuthMiddleware(sessions, profiles);
    const app = express();
    app.use(express.json({ limit: '8mb' }));
    app.use(cookieParser());
    app.use(
      '/api/library',
      createLibraryRoutes({
        jellyfin,
        catalog,
        seerr,
        requireAuth,
        requireAdmin,
        externalArtwork: async () => [],
      })
    );
    server = app.listen(0);
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterEach(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    fs.rmSync(dir, { recursive: true, force: true });
    uploadItemImage.mockClear();
  });

  it('never passes on a file that can run scripts as a picture', async () => {
    const read = () =>
      fetch(`${base}/api/library/image/item-1/Primary`, {
        headers: { Cookie: `${SESSION_COOKIE}=${memberCookie}` },
      });
    const picture = await read();
    expect(picture.status).toBe(200);
    expect(picture.headers.get('content-type')).toContain('image/jpeg');

    for (const type of ['image/svg+xml', 'text/html; charset=utf-8']) {
      vi.mocked(jellyfin.fetchItemImage).mockResolvedValueOnce(
        new Response('<svg onload="alert(1)"/>', { headers: { 'content-type': type } })
      );
      const res = await read();
      expect(res.status).toBe(404);
      expect(await res.text()).toBe('');
    }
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
    const list = (await getRes.json()) as { images: { language?: string }[]; providers: string[] };
    expect(list.providers).toEqual(['TheMovieDb']);
    // A picture without words is not the same as one nobody knows the language of
    expect(list.images.map(({ language }) => language)).toEqual(['en', undefined, '']);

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

  it('requires authentication for library image proxy', async () => {
    expect((await fetch(`${base}/api/library/image/item-1/Primary`)).status).toBe(401);
    const authed = await fetch(`${base}/api/library/image/item-1/Primary`, {
      headers: { Cookie: `${SESSION_COOKIE}=${memberCookie}` },
    });
    expect(authed.status).toBe(200);
    expect(authed.headers.get('content-type')).toContain('image/jpeg');
  });

  it('rejects private/loopback/metadata remote artwork URLs with 400', async () => {
    for (const imageUrl of [
      'http://127.0.0.1/secret.png',
      'http://10.0.0.5/secret.png',
      'http://169.254.169.254/latest/meta-data/',
      'http://100.64.0.1/internal.png',
      'http://[::ffff:127.0.0.1]/secret.png',
      'http://localhost:8096/Items/1/Images/Primary',
    ]) {
      const res = await fetch(`${base}/api/library/artwork`, {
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
          imageUrl,
        }),
      });
      expect(res.status).toBe(400);
    }
    expect(uploadItemImage).not.toHaveBeenCalled();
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
      isOn: true,
      getArtworkDetail: vi.fn().mockResolvedValue({
        originalTitle: '薬屋のひとりごと',
        ids: {},
        images: [
          {
            url: 'https://image.tmdb.org/t/p/original/s1.jpg',
            thumbnailUrl: 'https://image.tmdb.org/t/p/w500/s1.jpg',
            provider: 'TheMovieDb',
            width: 0,
            height: 0,
            rating: 0,
          },
        ],
      }),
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
      createLibraryRoutes({
        jellyfin,
        catalog,
        artwork,
        seerr,
        requireAuth,
        requireAdmin,
        externalArtwork: async () => [],
      })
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

    expect((await fetch(`${base}${applied.poster}`)).status).toBe(401);
    const imgRes = await fetch(`${base}${applied.poster}`, {
      headers: { Cookie: `${SESSION_COOKIE}=${adminCookie}` },
    });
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

  it('removes the series and not the movie with the same number', async () => {
    const film = {
      id: 'tmdb-movie-7',
      tmdbId: 7,
      category: 'movies' as const,
      format: 'movie' as const,
      title: 'Night Train',
      year: '2020',
      rating: 7,
      overview: '',
      genres: [],
      runtimeMin: 90,
      releaseStatus: 'Released',
      studio: 'Studio',
      poster: '',
      backdrop: '',
    };
    catalog.upsert(film);
    catalog.upsert({ ...film, id: 'tmdb-tv-7', category: 'tv', format: 'tv', title: 'Paper Fox' });
    await fetch(`${base}/api/library/catalog/7?mediaType=tv`, {
      method: 'DELETE',
      headers: { Cookie: `${SESSION_COOKIE}=${adminCookie}` },
    });
    const left = catalog.list().filter(({ tmdbId }) => tmdbId === 7);
    expect(left.map(({ id }) => id)).toEqual(['tmdb-movie-7']);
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
        await new Promise((resolve) => setTimeout(resolve, 200));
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

  it('resolves relative dataDir paths and survives rename EBUSY during saveBuffer', () => {
    const originalCwd = process.cwd();
    const parentDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yotsuba-rel-art-'));
    const origRename = fs.renameSync;
    let attempts = 0;
    const renameSpy = vi.spyOn(fs, 'renameSync').mockImplementation((src, dest) => {
      attempts += 1;
      if (attempts === 1) {
        throw Object.assign(new Error('busy'), { code: 'EBUSY' });
      }
      return origRename(src, dest);
    });
    try {
      process.chdir(parentDir);
      const relStore = new ArtworkStore(path.join('rel', 'data'));
      const png = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
      relStore.saveBuffer('movie', 101, 'Primary', png, 'image/png');
      const saved = relStore.readFile('movie', 101, 'Primary');
      expect(saved).not.toBeNull();
      expect(path.isAbsolute(saved!.filePath)).toBe(true);
      expect(saved!.filePath).toBe(path.resolve(parentDir, 'rel', 'data', 'artwork', 'movie-101-primary.png'));
      expect(attempts).toBeGreaterThanOrEqual(2);
    } finally {
      renameSpy.mockRestore();
      process.chdir(originalCwd);
      fs.rmSync(parentDir, { recursive: true, force: true });
    }
  });
});

describe('remote artwork SSRF protection', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('blocks private, loopback, link-local, CGNAT, multicast, unspecified, metadata, and IPv4-mapped IPv6 ranges', () => {
    for (const ip of [
      '0.0.0.0',
      '10.0.0.1',
      '10.255.255.254',
      '100.64.0.1',
      '100.127.255.254',
      '127.0.0.1',
      '127.42.0.9',
      '169.254.0.1',
      '169.254.169.254',
      '172.16.0.1',
      '172.31.255.254',
      '192.0.0.1',
      '192.168.1.1',
      '198.18.0.1',
      '224.0.0.1',
      '255.255.255.255',
      '::',
      '::1',
      '::ffff:127.0.0.1',
      '::ffff:10.0.0.1',
      '::ffff:169.254.169.254',
      '::ffff:7f00:1',
      '::ffff:8.8.8.8',
      '::127.0.0.1',
      '64:ff9b::127.0.0.1',
      '2002:7f00:0001::',
      'fc00::1',
      'fd12:3456:789a::1',
      'fe80::1',
      'fe80::1%eth0',
      'fec0::1',
      'ff02::1',
    ]) {
      expect(isBlockedRemoteImageIp(ip), `expected ${ip} to be blocked`).toBe(true);
    }

    for (const ip of [
      '1.1.1.1',
      '8.8.8.8',
      '100.63.255.255',
      '100.128.0.0',
      '172.15.255.255',
      '172.32.0.0',
      '151.101.1.69',
      '2606:2800:220:1:248:1893:25c8:1946',
    ]) {
      expect(isBlockedRemoteImageIp(ip), `expected ${ip} to be allowed`).toBe(false);
    }
  });

  const mockHttpsHop = (
    responses: Array<{
      statusCode: number;
      headers: Record<string, string>;
      chunks?: Buffer[];
    }>
  ) => {
    const calls: https.RequestOptions[] = [];
    let idx = 0;
    const spy = vi.spyOn(https, 'request').mockImplementation((...args: unknown[]) => {
      const opts = args[0] as https.RequestOptions;
      const cb = args[1] as (res: http.IncomingMessage) => void;
      calls.push(opts);
      const spec = responses[idx++];
      const req = Object.assign(new EventEmitter(), {
        end: () => {
          const lookup = opts.lookup as net.LookupFunction;
          lookup(String(opts.hostname), { all: true, verbatim: true }, (err) => {
            if (err) {
              queueMicrotask(() => req.emit('error', err));
              return;
            }
            const res = Object.assign(new EventEmitter(), {
              statusCode: spec.statusCode,
              headers: spec.headers,
              complete: true,
              destroy: vi.fn(),
            }) as unknown as http.IncomingMessage;
            queueMicrotask(() => {
              cb(res);
              if (spec.chunks) {
                setImmediate(() => {
                  for (const chunk of spec.chunks!) {
                    res.emit('data', chunk);
                  }
                  res.emit('end');
                });
              }
            });
          });
        },
        destroy: vi.fn(),
      }) as unknown as http.ClientRequest;
      return req;
    });
    return { spy, calls };
  };

  it('rejects hostnames that resolve to private/loopback IPs including mixed DNS results', async () => {
    const lookup = createSafeImageLookup((_host, _opts, cb) => {
      cb(null, [
        { address: '2606:4700::1111', family: 6 },
        { address: '127.0.0.1', family: 4 },
      ]);
    });

    const err = await new Promise<Error | null>((resolve) => {
      lookup('evil.example', { all: true }, (lookupErr) => resolve(lookupErr));
    });
    expect(err?.message).toMatch(/not allowed/i);

    const singleErr = await new Promise<Error | null>((resolve) => {
      lookup('evil.example', { all: false }, (lookupErr) => resolve(lookupErr));
    });
    expect(singleErr?.message).toMatch(/not allowed/i);

    const localhostErr = await new Promise<Error | null>((resolve) => {
      lookup('localhost', { all: false }, (lookupErr) => resolve(lookupErr));
    });
    expect(localhostErr?.message).toMatch(/not allowed/i);
  });

  it('blocks DNS rebinding at socket connect time before connecting to a local HTTP server', async () => {
    let hits = 0;
    const localServer = http.createServer((_req, res) => {
      hits += 1;
      res.writeHead(200, { 'content-type': 'image/png' });
      res.end(Buffer.from('secret'));
    });
    await new Promise<void>((resolve) => localServer.listen(0, '127.0.0.1', resolve));
    const port = (localServer.address() as AddressInfo).port;

    vi.spyOn(dns, 'lookup').mockImplementation((...args: unknown[]) => {
      const cb = args[args.length - 1] as (
        err: NodeJS.ErrnoException | null,
        addresses: dns.LookupAddress[]
      ) => void;
      cb(null, [{ address: '127.0.0.1', family: 4 }]);
    });

    try {
      await expect(fetchImageBuffer(`http://rebind.example:${port}/secret.png`)).rejects.toThrow(
        /not allowed/i
      );
      expect(hits).toBe(0);
    } finally {
      localServer.closeAllConnections();
      await new Promise<void>((resolve) => localServer.close(() => resolve()));
    }
  });

  it('rejects redirect hops to a private IP without connecting', async () => {
    vi.spyOn(dns, 'lookup').mockImplementation((...args: unknown[]) => {
      const cb = args[args.length - 1] as (
        err: NodeJS.ErrnoException | null,
        addresses: dns.LookupAddress[]
      ) => void;
      cb(null, [{ address: '2606:4700::1111', family: 6 }]);
    });
    const { spy, calls } = mockHttpsHop([
      { statusCode: 302, headers: { location: 'http://192.168.1.10/admin.png' } },
    ]);

    await expect(fetchImageBuffer('https://cdn.example/poster.png')).rejects.toThrow(/not allowed/i);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(calls[0].servername).toBe('cdn.example');
    expect((calls[0].headers as Record<string, string>).Host).toBe('cdn.example');
  });

  it('refuses addresses with a password, also after a redirect', async () => {
    await expect(fetchImageBuffer('https://user:pass@cdn.example.com/a.png')).rejects.toThrow(/password/i);
    await expect(fetchImageBuffer('https://user@cdn.example.com/a.png')).rejects.toThrow(/password/i);
  });

  it('looks into a downloaded picture instead of trusting its header', async () => {
    vi.spyOn(dns, 'lookup').mockImplementation((...args: unknown[]) => {
      const cb = args[args.length - 1] as (err: null, addresses: dns.LookupAddress[]) => void;
      cb(null, [{ address: '2606:4700::1111', family: 6 }]);
    });
    const webp = Buffer.from('RIFF\0\0\0\0WEBPVP8 ', 'latin1');
    mockHttpsHop([
      { statusCode: 200, headers: { 'content-type': 'image/png' }, chunks: [Buffer.from('<html>')] },
      { statusCode: 200, headers: { 'content-type': 'image/png' }, chunks: [webp] },
    ]);
    await expect(fetchImageBuffer('https://cdn.example/a.png')).rejects.toThrow(/not a PNG/i);
    expect((await fetchImageBuffer('https://cdn.example/b.png')).contentType).toBe('image/webp');
  });

  it('reads uploads by their content and size', () => {
    const asUrl = (type: string, bytes: Buffer) => `data:${type};base64,${bytes.toString('base64')}`;
    const jpeg = Buffer.from('ffd8ffe000104a464946', 'hex');
    expect(parseDataUrlImage(asUrl('image/png', jpeg))?.contentType).toBe('image/jpeg');
    expect(parseDataUrlImage(asUrl('image/png', Buffer.from('plain text')))).toBeNull();
    expect(parseDataUrlImage(asUrl('image/jpeg', jpeg), jpeg.length)).not.toBeNull();
    expect(parseDataUrlImage(asUrl('image/jpeg', jpeg), jpeg.length - 1)).toBeNull();
    expect(parseDataUrlImage(undefined)).toBeNull();
  });

  it('rejects redirects to non-HTTP schemes and chains exceeding 3 hops', async () => {
    vi.spyOn(dns, 'lookup').mockImplementation((...args: unknown[]) => {
      const cb = args[args.length - 1] as (
        err: NodeJS.ErrnoException | null,
        addresses: dns.LookupAddress[]
      ) => void;
      cb(null, [{ address: '2606:4700::1111', family: 6 }]);
    });
    const first = mockHttpsHop([
      { statusCode: 302, headers: { location: 'file:///etc/passwd' } },
    ]);

    await expect(fetchImageBuffer('https://cdn.example/a.png')).rejects.toThrow(/HTTP or HTTPS/i);
    expect(first.spy).toHaveBeenCalledTimes(1);

    first.spy.mockRestore();
    const loop = mockHttpsHop([
      { statusCode: 302, headers: { location: 'https://cdn.example/hop-1.png' } },
      { statusCode: 302, headers: { location: 'https://cdn.example/hop-2.png' } },
      { statusCode: 302, headers: { location: 'https://cdn.example/hop-3.png' } },
      { statusCode: 302, headers: { location: 'https://cdn.example/hop-4.png' } },
    ]);

    await expect(fetchImageBuffer('https://cdn.example/start.png')).rejects.toThrow(
      /Too many redirects/i
    );
    expect(loop.spy).toHaveBeenCalledTimes(4);
  });

  it('follows up to 3 valid redirects with Host/SNI preserved and enforces max byte limits', async () => {
    vi.spyOn(dns, 'lookup').mockImplementation((...args: unknown[]) => {
      const cb = args[args.length - 1] as (
        err: NodeJS.ErrnoException | null,
        addresses: dns.LookupAddress[]
      ) => void;
      cb(null, [{ address: '2606:4700::1111', family: 6 }]);
    });
    const pngBytes = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
    const ok = mockHttpsHop([
      { statusCode: 301, headers: { location: '/hop-1.png' } },
      { statusCode: 302, headers: { location: 'https://cdn2.example/hop-2.png' } },
      { statusCode: 307, headers: { location: 'https://cdn2.example/final.png' } },
      { statusCode: 200, headers: { 'content-type': 'image/png' }, chunks: [pngBytes] },
    ]);

    const result = await fetchImageBuffer('https://cdn.example/start.png');
    expect(ok.spy).toHaveBeenCalledTimes(4);
    expect(ok.calls[3].servername).toBe('cdn2.example');
    expect((ok.calls[3].headers as Record<string, string>).Host).toBe('cdn2.example');
    expect(result.contentType).toBe('image/png');
    expect(result.buffer.equals(pngBytes)).toBe(true);

    ok.spy.mockRestore();
    mockHttpsHop([
      {
        statusCode: 200,
        headers: { 'content-type': 'image/png' },
        chunks: [Buffer.alloc(6 * 1024 * 1024), Buffer.alloc(5 * 1024 * 1024)],
      },
    ]);
    await expect(fetchImageBuffer('https://cdn.example/huge.png')).rejects.toThrow(
      /maximum allowed size/i
    );
  });
});

describe('library routes grace window, metadata backfill, Season 0 counts, watchThresholds, and JellyfinError handling', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('omits recently kept catalog entries inside the grace window and preserves valid runtimeMin', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yotsuba-lib-race-'));
    try {
      const catalog = new CatalogStore(dir);
      const recent = catalog.upsert({
        id: 'tmdb-movie-10',
        tmdbId: 10,
        category: 'movies',
        format: 'movie',
        title: 'Recently Deleted',
        year: '2025',
        rating: 8,
        poster: '',
        backdrop: '',
        overview: '',
        genres: [],
        runtimeMin: 120,
        releaseStatus: 'Released',
        studio: '',
      });
      const old = catalog.upsert({
        id: 'tmdb-movie-20',
        tmdbId: 20,
        category: 'movies',
        format: 'movie',
        title: 'Old Duplicate',
        year: '2024',
        rating: 7,
        poster: '',
        backdrop: '',
        overview: '',
        genres: [],
        runtimeMin: 100,
        releaseStatus: 'Released',
        studio: '',
      });
      const staleCatalog = catalog.upsert({
        id: 'tmdb-movie-30',
        tmdbId: 30,
        category: 'movies',
        format: 'movie',
        title: 'Runtime Protected',
        year: '2024',
        rating: 7.5,
        poster: '',
        backdrop: '',
        overview: '',
        genres: [],
        runtimeMin: 112,
        releaseStatus: 'Released',
        studio: '',
      });
      const expiredIso = new Date(Date.now() - 10 * 60_000).toISOString();
      fs.writeFileSync(
        path.join(dir, 'catalog.json'),
        JSON.stringify([
          recent,
          { ...old, addedAt: expiredIso, keptAt: expiredIso },
          { ...staleCatalog, addedAt: expiredIso, keptAt: expiredIso },
        ]),
        'utf8'
      );
      const reloadedCatalog = new CatalogStore(dir);

      const app = express();
      app.use(
        '/api/library',
        createLibraryRoutes({
          jellyfin: {
            getUserViews: async () => [{ Id: 'v1', Name: 'Movies', CollectionType: 'movies' }],
            getLibraryItems: async () => [
              { Id: '10', Name: 'Recently Deleted', Type: 'Movie', ProviderIds: { Tmdb: '10' } },
              { Id: '20', Name: 'Old Duplicate', Type: 'Movie', ProviderIds: { Tmdb: '20' } },
            ],
            getLibraryEpisodes: async () => [],
          } as unknown as JellyfinClient,
          catalog: reloadedCatalog,
          seerr: {
            getMediaDetail: async () => ({ runtimeMin: 0, releaseStatus: 'Released' }),
          } as unknown as SeerrClient,
          requireAuth: (req, _res, next) => {
            (req as unknown as { session: object }).session = {
              userId: 'u1',
              jellyfinToken: 'tok',
              isAdmin: true,
            };
            next();
          },
          requireAdmin: (_req, _res, next) => next(),
        })
      );

      const srv = app.listen(0, '127.0.0.1');
      await new Promise<void>((resolve) => srv.once('listening', resolve));
      try {
        const port = (srv.address() as AddressInfo).port;
        const res = await fetch(`http://127.0.0.1:${port}/api/library`);
        expect(res.status).toBe(200);
        const body = (await res.json()) as { items: Array<{ id: string; runtimeMin: number }> };
        expect(body.items.map((i) => i.id)).toEqual(['jf-10', 'jf-20', 'tmdb-movie-30']);
        expect(body.items.find((i) => i.id === 'tmdb-movie-30')?.runtimeMin).toBe(112);

        // Recent overlapping entry stays on disk; expired overlapping entry is pruned
        expect(reloadedCatalog.list().map((e) => e.id).sort()).toEqual([
          'tmdb-movie-10',
          'tmdb-movie-30',
        ]);
        expect(reloadedCatalog.list().find((e) => e.id === 'tmdb-movie-30')?.runtimeMin).toBe(112);
      } finally {
        await new Promise<void>((resolve) => srv.close(() => resolve()));
      }
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('excludes Season 0 from counts, enforces watchThresholds on detail, and revokes stale 401 sessions', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yotsuba-detail-'));
    try {
      const sessions = new SessionStore(dir);
      const sess = sessions.create({
        userId: 'u1',
        username: 'user',
        isAdmin: false,
        jellyfinToken: 'stale-tok',
      });
      const MIN = 600_000_000;
      let mode: 'series' | 'movie-finished' | 'unauthorized' | 'forbidden' | 'missing' = 'series';
      const { JellyfinError } = await import('../services/jellyfinClient.js');

      const app = express();
      app.use(
        '/api/library',
        createLibraryRoutes({
          jellyfin: {
            getPlaybackThresholds: async () => ({
              minResumePct: 5,
              maxResumePct: 90,
              minResumeDurationSeconds: 300,
            }),
            getUserViews: async () => {
              if (mode === 'unauthorized') throw new JellyfinError('Unauthorized', 401);
              return [];
            },
            getItem: async () => {
              if (mode === 'forbidden') throw new JellyfinError('Forbidden', 403);
              if (mode === 'missing') throw new JellyfinError('Not found', 404);
              if (mode === 'movie-finished') {
                return {
                  Id: 'm-1',
                  Name: 'Movie',
                  Type: 'Movie',
                  RunTimeTicks: 100 * MIN,
                  UserData: {
                    PlaybackPositionTicks: 92 * MIN,
                    LastPlayedDate: '2026-12-10T10:00:00Z',
                  },
                };
              }
              return { Id: 's-1', Name: 'Show', Type: 'Series' };
            },
            getSeriesEpisodes: async () => [
              { Id: 'sp1', ParentIndexNumber: 0, IndexNumber: 1, RunTimeTicks: 24 * MIN },
              {
                Id: 'ep1',
                ParentIndexNumber: 1,
                IndexNumber: 1,
                RunTimeTicks: 24 * MIN,
                UserData: {
                  PlaybackPositionTicks: 23 * MIN,
                  LastPlayedDate: '2026-12-11T10:00:00Z',
                },
              },
              { Id: 'ep2', ParentIndexNumber: 1, IndexNumber: 2, RunTimeTicks: 24 * MIN },
            ],
          } as unknown as JellyfinClient,
          catalog: new CatalogStore(dir),
          sessions,
          keyLoader: { getKeys: () => ({ jellyfin: 'api-key' }) } as unknown as {
            getKeys: () => { jellyfin: string };
          } as never,
          seerr: {} as SeerrClient,
          requireAuth: (req, _res, next) => {
            (req as unknown as { session: object }).session = sess;
            next();
          },
          requireAdmin: (_req, _res, next) => next(),
        })
      );

      const srv = app.listen(0, '127.0.0.1');
      await new Promise<void>((resolve) => srv.once('listening', resolve));
      try {
        const port = (srv.address() as AddressInfo).port;
        const base = `http://127.0.0.1:${port}/api/library`;

        const seriesRes = await fetch(`${base}/s-1/detail`);
        expect(seriesRes.status).toBe(200);
        const seriesBody = (await seriesRes.json()) as {
          episodes: Array<{ jellyfinEpisodeId: string; progressPct?: number }>;
          resumeEpisode?: number;
          lastPlayedAt?: string;
        };
        expect(seriesBody.episodes).toHaveLength(3);
        expect(seriesBody.episodes.find((e) => e.jellyfinEpisodeId === 'ep1')?.progressPct).toBeUndefined();
        expect(seriesBody.resumeEpisode).toBeUndefined();
        expect(seriesBody.lastPlayedAt).toBe('2026-12-11T10:00:00Z');

        mode = 'movie-finished';
        const movieRes = await fetch(`${base}/m-1/detail`);
        expect(movieRes.status).toBe(200);
        expect(await movieRes.json()).toMatchObject({
          lastPlayedAt: '2026-12-10T10:00:00Z',
        });

        mode = 'forbidden';
        expect((await fetch(`${base}/s-1/detail`)).status).toBe(403);
        expect(sessions.get(sess.sessionId)).toBeTruthy();

        mode = 'missing';
        expect((await fetch(`${base}/s-1/detail`)).status).toBe(404);
        expect(sessions.get(sess.sessionId)).toBeTruthy();

        mode = 'unauthorized';
        const unauthRes = await fetch(base);
        expect(unauthRes.status).toBe(401);
        expect(sessions.get(sess.sessionId)).toBeNull();
      } finally {
        await new Promise<void>((resolve) => srv.close(() => resolve()));
      }
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
