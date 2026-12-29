import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express, { RequestHandler } from 'express';
import { Server } from 'node:http';
import { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDownloadsRoutes } from '../routes/downloadsRoutes.js';
import { DownloadRemover } from '../services/downloadRemover.js';
import { ArrTitles } from '../services/downloads/arrTitles.js';
import { DownloadManager, ReleaseNotFoundError } from '../services/downloads/downloadManager.js';
import { DownloadOverviewReader } from '../services/downloads/downloadOverview.js';
import { SeerrClient } from '../services/seerrClient.js';
import { ArtworkStore } from '../store/artworkStore.js';
import { CatalogStore } from '../store/catalogStore.js';
import { SubtitleVisibilityStore } from '../store/subtitleVisibilityStore.js';

describe('downloadsRoutes', () => {
  let dir: string;
  let server: Server;
  let base: string;
  const allow: RequestHandler = (_req, _res, next) => next();

  let manager: {
    searchReleases: ReturnType<typeof vi.fn>;
    list: ReturnType<typeof vi.fn>;
    episodesOf: ReturnType<typeof vi.fn>;
    isRunning: ReturnType<typeof vi.fn>;
    start: ReturnType<typeof vi.fn>;
    forget: ReturnType<typeof vi.fn>;
    retry: ReturnType<typeof vi.fn>;
    cancel: ReturnType<typeof vi.fn>;
    dismiss: ReturnType<typeof vi.fn>;
    searchSubtitles: ReturnType<typeof vi.fn>;
    readContents: ReturnType<typeof vi.fn>;
  };
  let remover: {
    clear: ReturnType<typeof vi.fn>;
    cancel: ReturnType<typeof vi.fn>;
    deleteTitle: ReturnType<typeof vi.fn>;
    deleteEpisodes: ReturnType<typeof vi.fn>;
  };
  let overview: {
    read: ReturnType<typeof vi.fn>;
    readRecent: ReturnType<typeof vi.fn>;
  };
  const upcoming = { list: vi.fn(async () => ['al-7']), change: vi.fn(async () => {}) };
  let titles: { findExisting: ReturnType<typeof vi.fn> };
  let catalog: CatalogStore;
  let artwork: ArtworkStore;
  let subtitleVisibility: SubtitleVisibilityStore;
  let getMediaItemIds: ReturnType<typeof vi.fn>;

  beforeEach(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yotsuba-routes-'));
    manager = {
      searchReleases: vi.fn(async () => ({ releases: [] })),
      list: vi.fn(() => []),
      episodesOf: vi.fn(() => null),
      isRunning: vi.fn(() => false),
      start: vi.fn(async () => undefined),
      forget: vi.fn(async () => undefined),
      retry: vi.fn(async () => undefined),
      cancel: vi.fn(async () => undefined),
      dismiss: vi.fn(async () => undefined),
      searchSubtitles: vi.fn(),
      readContents: vi.fn(async () => ({ episodes: [1, 2] })),
    };
    remover = {
      clear: vi.fn(async () => undefined),
      cancel: vi.fn(async () => undefined),
      deleteTitle: vi.fn(async () => undefined),
      deleteEpisodes: vi.fn(async () => undefined),
    };
    overview = {
      read: vi.fn(async () => ({ downloads: [] })),
      readRecent: vi.fn(async () => []),
    };
    titles = {
      findExisting: vi.fn(async () => undefined),
    };
    catalog = new CatalogStore(dir);
    artwork = new ArtworkStore(dir);
    subtitleVisibility = new SubtitleVisibilityStore(dir);
    getMediaItemIds = vi.fn(async () => []);
    const app = express();
    app.use(express.json());
    app.use(
      '/api/downloads',
      createDownloadsRoutes({
        manager: manager as unknown as DownloadManager,
        overview: overview as unknown as DownloadOverviewReader,
        remover: remover as unknown as DownloadRemover,
        titles: titles as unknown as ArrTitles,
        upcoming,
        catalog,
        artwork,
        forgetSubtitles: (itemIds) => void subtitleVisibility.removeItems(itemIds),
        getMediaItemIds,
        seerr: { getMediaDetail: vi.fn(async () => null) } as unknown as SeerrClient,
        requireAdmin: allow,
        requireAdminOrMod: allow,
      })
    );
    server = app.listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  const putUpcoming = (body: object) =>
    fetch(`${base}/api/downloads/upcoming`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

  it('says and changes what is downloaded by itself', async () => {
    expect(await (await fetch(`${base}/api/downloads/upcoming`)).json()).toEqual({ ids: ['al-7'] });
    const card = { tmdbId: 5, entryId: 7, format: 'anime-series', title: 'Paper Fox' };
    expect((await putUpcoming({ ...card, isOn: true })).status).toBe(200);
    expect(upcoming.change).toHaveBeenCalledWith(expect.objectContaining(card), true);
    expect((await putUpcoming({ ...card, tmdbId: 0, isOn: true })).status).toBe(400);
    expect((await putUpcoming(card)).status).toBe(400);
    expect(upcoming.change).toHaveBeenCalledTimes(1);
  });

  afterEach(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(dir, { recursive: true, force: true });
  });

  const post = (url: string, body: unknown) =>
    fetch(`${base}${url}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });

  it('rejects invalid format, tmdbId, and season values with 400', async () => {
    expect((await fetch(`${base}/api/downloads/releases?tmdbId=1&format=bad`)).status).toBe(400);
    expect((await fetch(`${base}/api/downloads/releases?tmdbId=0&format=movie`)).status).toBe(400);
    expect((await fetch(`${base}/api/downloads/releases?tmdbId=5&format=tv&season=0`)).status).toBe(400);

    expect((await post('/api/downloads', { tmdbId: -1, format: 'movie', picks: [{ releaseId: 'r1' }] })).status).toBe(400);
    expect((await post('/api/downloads', { tmdbId: 1, format: 'book', picks: [{ releaseId: 'r1' }] })).status).toBe(400);
    expect((await post('/api/downloads', { tmdbId: 1, format: 'tv', season: null, picks: [{ releaseId: 'r1' }] })).status).toBe(400);
    expect((await post('/api/downloads', { tmdbId: 1, format: 'tv', season: 'abc', picks: [{ releaseId: 'r1' }] })).status).toBe(400);

    expect((await post('/api/downloads/free', { tmdbId: 0, format: 'movie' })).status).toBe(400);
    expect((await post('/api/downloads', { tmdbId: 1, format: 'tv', season: 0, picks: [{ releaseId: 'r1' }] })).status).toBe(400);
    expect((await post('/api/downloads/free', { tmdbId: 1, format: 'tv', season: '' })).status).toBe(400);
    expect((await post('/api/downloads/free', { tmdbId: 1, format: 'tv', season: 'NaN' })).status).toBe(400);
    expect((await post('/api/downloads/free', { tmdbId: 1, format: 'tv', season: -1 })).status).toBe(400);
    expect((await post('/api/downloads/free', { tmdbId: 1, format: 'tv', season: 1.5 })).status).toBe(400);
    expect((await post('/api/downloads/free', { tmdbId: 1, format: 'movie', season: 1 })).status).toBe(400);
  });

  it('starts exactly the picked episodes', async () => {
    const body = { tmdbId: 5, format: 'tv', title: 'Show', season: 0 };
    const picks = [{ releaseId: 'r1', episodes: [7, 2] }];
    expect((await post('/api/downloads', { ...body, picks })).status).toBe(200);
    expect(manager.start).toHaveBeenCalledWith(
      expect.objectContaining({ tmdbId: 5 }),
      0,
      [{ releaseId: 'r1', episodes: [2, 7] }],
      { replacing: false, replace: false, endsOthers: [], kept: undefined }
    );
    const twice = [{ releaseId: 'r1' }, { releaseId: 'r2' }];
    expect((await post('/api/downloads', { ...body, season: 'all', picks: twice })).status).toBe(400);
    const wrong = [{ releaseId: 'r1', episodes: ['x'] }];
    expect((await post('/api/downloads', { ...body, season: 1, picks: wrong })).status).toBe(400);
  });

  it('shows what is inside a release of one season', async () => {
    const read = (query: string) => fetch(`${base}/api/downloads/releases/contents?${query}`);
    const title = 'tmdbId=5&format=tv&title=Harbour';
    const res = await read(`${title}&season=0&releaseId=r1`);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ episodes: [1, 2] });
    expect(manager.readContents).toHaveBeenCalledWith(
      expect.objectContaining({ tmdbId: 5, title: 'Harbour' }),
      0,
      'r1',
      expect.any(AbortSignal)
    );

    expect((await read(`${title}&season=all&releaseId=r1`)).status).toBe(400);
    expect((await read('season=1&releaseId=r1')).status).toBe(400);
    expect(manager.readContents).toHaveBeenCalledTimes(1);

    manager.readContents.mockRejectedValueOnce(new ReleaseNotFoundError('Not listed any more'));
    expect((await read(`${title}&season=1&releaseId=gone`)).status).toBe(404);
  });

  it('stops opening a release when the page is left', async () => {
    let signal: AbortSignal | undefined;
    manager.readContents.mockImplementationOnce(
      (_target: unknown, _season: number, _id: string, given: AbortSignal) => {
        signal = given;
        return new Promise(() => {});
      }
    );
    const page = new AbortController();
    const url = `${base}/api/downloads/releases/contents?tmdbId=5&format=tv&title=Harbour&season=1&releaseId=r1`;
    const asked = fetch(url, { signal: page.signal }).catch(() => undefined);
    await vi.waitFor(() => expect(signal).toBeDefined());
    page.abort();
    await asked;
    await vi.waitFor(() => expect(signal!.aborted).toBe(true));
  });

  it('treats season null on /free as deleting the whole title, not season 0', async () => {
    const res = await post('/api/downloads/free', { tmdbId: 42, format: 'tv', title: 'Show', season: null });
    expect(res.status).toBe(200);
    expect(remover.deleteTitle).toHaveBeenCalledWith(expect.objectContaining({ tmdbId: 42 }));
    expect(remover.deleteEpisodes).not.toHaveBeenCalled();
  });

  it('deletes the chosen episodes of each season and nothing else', async () => {
    getMediaItemIds.mockImplementation(async ({ season }) => [`item-${season}`]);
    const episodes = [{ season: 1, number: 13 }, { season: 1, number: 12 }, { season: 2, number: 1 }];
    const show = { tmdbId: 42, format: 'tv', title: 'Show' };
    expect((await post('/api/downloads/free', { ...show, episodes })).status).toBe(200);
    expect(remover.deleteEpisodes).toHaveBeenCalledWith(expect.objectContaining({ tmdbId: 42 }), [
      { season: 1, numbers: [13, 12] },
      { season: 2, numbers: [1] },
    ]);
    expect(manager.forget.mock.calls.map((call) => call.slice(1))).toEqual([[1, [13, 12]], [2, [1]]]);
    expect(getMediaItemIds).toHaveBeenCalledWith(expect.objectContaining({ season: 1, episodes: [13, 12] }));
    expect(remover.deleteTitle).not.toHaveBeenCalled();
  });

  it('never takes the whole series for one card of it', async () => {
    const card = { tmdbId: 42, format: 'anime-series', title: 'Show', entryId: 7 };
    expect((await post('/api/downloads/free', card)).status).toBe(400);
    expect(remover.deleteTitle).not.toHaveBeenCalled();
    expect((await post('/api/downloads/free', { ...card, episodes: [{ season: 1, number: 2 }] })).status).toBe(200);
    expect((await post('/api/downloads/free', { ...card, format: 'anime-movie' })).status).toBe(200);
    expect(remover.deleteTitle).toHaveBeenCalledOnce();
  });

  it('never takes a wrong list of episodes for the whole title', async () => {
    const show = { tmdbId: 42, format: 'tv', title: 'Show' };
    for (const episodes of [[], null, 'all', [{ season: 1 }], [{ number: 1 }], [null]]) {
      expect((await post('/api/downloads/free', { ...show, episodes })).status).toBe(400);
    }
    const movie = { ...show, format: 'movie', episodes: [{ season: 1, number: 1 }] };
    expect((await post('/api/downloads/free', movie)).status).toBe(400);
    expect(remover.deleteTitle).not.toHaveBeenCalled();
    expect(remover.deleteEpisodes).not.toHaveBeenCalled();
  });

  it('returns 404 when cancelling an unknown external download', async () => {
    expect((await post('/api/downloads/missing-id/cancel', {})).status).toBe(404);
  });

  it('does not forget or clear existing downloads when replacement release is missing', async () => {
    manager.isRunning.mockReturnValue(true);
    manager.episodesOf.mockImplementation(() => {
      throw new ReleaseNotFoundError('This release is no longer listed');
    });

    const res = await post('/api/downloads', {
      tmdbId: 5,
      format: 'tv',
      season: 1,
      picks: [{ releaseId: 'expired' }],
      replace: true,
    });
    expect(res.status).toBe(404);
    expect(manager.forget).not.toHaveBeenCalled();
    expect(remover.clear).not.toHaveBeenCalled();
    expect(manager.start).not.toHaveBeenCalled();
  });

  it('leaves what is downloading to the manager, until the new release is checked', async () => {
    overview.read.mockResolvedValue({
      downloads: [
        {
          id: 'sonarr-1',
          startedBy: 'sonarr',
          tmdbId: 5,
          format: 'tv',
          season: 1,
          step: 'downloading',
          episodes: [],
          torrentHashes: ['abc'],
        },
      ],
    });
    const body = { tmdbId: 5, format: 'tv', season: 1, picks: [{ releaseId: 'new-rel' }] };
    expect((await post('/api/downloads', body)).status).toBe(409);
    expect(manager.start).not.toHaveBeenCalled();

    expect((await post('/api/downloads', { ...body, replace: true })).status).toBe(200);
    expect(remover.clear).not.toHaveBeenCalled();
    expect(manager.start.mock.calls[0][3]).toMatchObject({
      replace: true,
      endsOthers: [{ seasons: [1], torrentHashes: ['abc'] }],
    });
  });

  it('keeps a replaced title in the library after a cancel', async () => {
    const kept = { id: 'tmdb-movie-9', tmdbId: 9, format: 'movie', title: 'Kept' };
    const target = { tmdbId: 9, format: 'movie', title: 'Kept' };
    manager.list.mockReturnValue([{ id: 'own', target, kept }]);
    titles.findExisting.mockResolvedValueOnce({ id: 1 });
    await post('/api/downloads/own/cancel', {});
    expect(catalog.list()).toEqual([]);
    await post('/api/downloads/own/cancel', {});
    expect(manager.cancel).toHaveBeenCalledTimes(2);
    expect(catalog.list().map((e) => e.tmdbId)).toEqual([9]);
  });

  it('prunes hidden subtitle rules immediately on delete and defers replacement cleanup to post-import', async () => {
    subtitleVisibility.setHidden('ep-s1e1', 'emb:3', true);
    subtitleVisibility.setHidden('ep-s1e2', 'emb:4', true);
    subtitleVisibility.setHidden('ep-keep', 'emb:2', true);

    getMediaItemIds.mockResolvedValueOnce(['ep-s1e1', 'ep-s1e2']);
    const freeRes = await post('/api/downloads/free', {
      tmdbId: 42,
      format: 'tv',
      title: 'Show',
      season: 1,
    });
    expect(freeRes.status).toBe(200);
    expect(getMediaItemIds).toHaveBeenCalledWith({
      tmdbId: 42,
      mediaType: 'tv',
      season: 1,
      episodes: undefined,
    });
    expect(subtitleVisibility.getHidden('ep-s1e1')).toEqual([]);
    expect(subtitleVisibility.getHidden('ep-s1e2')).toEqual([]);
    expect(subtitleVisibility.getHidden('ep-keep')).toEqual(['emb:2']);

    // Starting a replacement must not prune existing subtitle rules before import finishes
    subtitleVisibility.setHidden('movie-1', 'emb:2', true);
    const okReplace = await post('/api/downloads', {
      tmdbId: 10,
      format: 'movie',
      picks: [{ releaseId: 'r2' }],
      replacing: true,
    });
    expect(okReplace.status).toBe(200);
    expect(manager.start).toHaveBeenCalledWith(
      expect.objectContaining({ tmdbId: 10, format: 'movie' }),
      null,
      [{ releaseId: 'r2', episodes: null }],
      { replacing: true, replace: false, endsOthers: [], kept: undefined }
    );
    expect(subtitleVisibility.getHidden('movie-1')).toEqual(['emb:2']);

    // Jellyfin lookup failure is non-fatal
    getMediaItemIds.mockRejectedValueOnce(new Error('jellyfin unreachable'));
    const tolerantFree = await post('/api/downloads/free', {
      tmdbId: 55,
      format: 'movie',
      title: 'Movie',
    });
    expect(tolerantFree.status).toBe(200);
  });

  it('removes orphaned artwork and catalog entry on whole-title delete without keepInCatalog', async () => {
    const png = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
    artwork.saveBuffer('movie', 77, 'Primary', png, 'image/png');
    catalog.upsert({
      id: 'tmdb-movie-77',
      tmdbId: 77,
      category: 'movies',
      format: 'movie',
      title: 'Delete Me',
      year: '2024',
      rating: 7,
      poster: '',
      backdrop: '',
      overview: '',
      genres: [],
      runtimeMin: 90,
      releaseStatus: 'Released',
      studio: '',
    });

    // Season delete preserves whole-title artwork and catalog entry
    artwork.saveBuffer('tv', 88, 'Primary', png, 'image/png');
    const seasonFree = await post('/api/downloads/free', {
      tmdbId: 88,
      format: 'tv',
      title: 'Keep Art Show',
      season: 1,
    });
    expect(seasonFree.status).toBe(200);
    expect(artwork.readFile('tv', 88, 'Primary')).not.toBeNull();

    // Whole-title delete WITH keepInCatalog preserves custom artwork
    const keepRes = await post('/api/downloads/free', {
      tmdbId: 88,
      format: 'tv',
      title: 'Keep Art Show',
      keepInCatalog: {
        id: 'tmdb-tv-88',
        tmdbId: '88',
        category: 'tv',
        format: 'tv',
        title: 'Keep Art Show',
        originalTitle: 'Behalten',
        releaseDate: '2024-02-03T00:00:00Z',
        rating: 8,
        episodes: [{ number: 1 }],
        overview: '',
        genres: [],
        runtimeMin: 40,
        releaseStatus: 'Finished',
        studio: '',
      },
    });
    expect(keepRes.status).toBe(200);
    expect(artwork.readFile('tv', 88, 'Primary')).not.toBeNull();
    // Saved like a title that was added, without anything else that was sent
    const kept = catalog.list().find((e) => e.tmdbId === 88);
    expect(kept).toMatchObject({ originalTitle: 'Behalten', releaseDate: '2024-02-03', year: '2024' });
    expect(kept).not.toHaveProperty('episodes');

    // Whole-title delete WITHOUT keepInCatalog cleans up artwork and catalog entry
    const fullFree = await post('/api/downloads/free', {
      tmdbId: 77,
      format: 'movie',
      title: 'Delete Me',
    });
    expect(fullFree.status).toBe(200);
    expect(artwork.readFile('movie', 77, 'Primary')).toBeNull();
    expect(catalog.list().some((e) => e.tmdbId === 77)).toBe(false);
  });

  it('returns 400 for malformed keepInCatalog and sanitizes non-string optional fields', async () => {
    const badKeep = { id: 'tmdb-1', title: 'Show', category: 'invalid', format: 'tv' };
    expect(
      (
        await post('/api/downloads', {
          tmdbId: 5,
          format: 'tv',
          season: 1,
          picks: [{ releaseId: 'r1' }],
          keepInCatalog: badKeep,
        })
      ).status
    ).toBe(400);
    expect(manager.start).not.toHaveBeenCalled();

    expect(
      (
        await post('/api/downloads/free', {
          tmdbId: 5,
          format: 'tv',
          title: 'Show',
          keepInCatalog: { id: '   ', title: 'Show', category: 'tv', format: 'tv' },
        })
      ).status
    ).toBe(400);
    expect(remover.deleteTitle).not.toHaveBeenCalled();

    const sanitizedRes = await post('/api/downloads/free', {
      tmdbId: 91,
      format: 'movie',
      title: 'Sanitized Film',
      keepInCatalog: {
        id: 'tmdb-movie-91',
        tmdbId: 91,
        category: 'movies',
        format: 'movie',
        title: 'Sanitized Film',
        releaseDate: 20240501,
        releaseStatus: { raw: 'Released' },
        genres: ['Action', 42, null],
        studios: ['Studio X', false],
      },
    });
    expect(sanitizedRes.status).toBe(200);
    expect(catalog.list().find((e) => e.tmdbId === 91)).toMatchObject({
      releaseDate: '',
      releaseStatus: 'Released',
      genres: ['Action'],
      studios: ['Studio X'],
    });
  });
});
