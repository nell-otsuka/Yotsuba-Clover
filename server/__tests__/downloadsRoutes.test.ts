import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express, { RequestHandler } from 'express';
import { Server } from 'node:http';
import { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDownloadsRoutes } from '../routes/downloadsRoutes.js';
import { BazarrClient } from '../services/bazarrClient.js';
import { DownloadRemover } from '../services/downloadRemover.js';
import { ArrTitles } from '../services/downloads/arrTitles.js';
import { DownloadManager, ReleaseNotFoundError } from '../services/downloads/downloadManager.js';
import { DownloadOverviewReader } from '../services/downloads/downloadOverview.js';
import { SeerrClient } from '../services/seerrClient.js';
import { CatalogStore } from '../store/catalogStore.js';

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
  };
  let remover: {
    clear: ReturnType<typeof vi.fn>;
    cancel: ReturnType<typeof vi.fn>;
    deleteTitle: ReturnType<typeof vi.fn>;
    deleteSeason: ReturnType<typeof vi.fn>;
  };
  let overview: {
    read: ReturnType<typeof vi.fn>;
    readRecent: ReturnType<typeof vi.fn>;
  };
  let titles: { findExisting: ReturnType<typeof vi.fn> };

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
    };
    remover = {
      clear: vi.fn(async () => undefined),
      cancel: vi.fn(async () => undefined),
      deleteTitle: vi.fn(async () => undefined),
      deleteSeason: vi.fn(async () => undefined),
    };
    overview = {
      read: vi.fn(async () => ({ downloads: [] })),
      readRecent: vi.fn(async () => []),
    };
    titles = {
      findExisting: vi.fn(async () => undefined),
    };
    const app = express();
    app.use(express.json());
    app.use(
      '/api/downloads',
      createDownloadsRoutes({
        manager: manager as unknown as DownloadManager,
        overview: overview as unknown as DownloadOverviewReader,
        remover: remover as unknown as DownloadRemover,
        titles: titles as unknown as ArrTitles,
        bazarr: { searchMissing: vi.fn(), replaceEnglish: vi.fn() } as unknown as BazarrClient,
        catalog: new CatalogStore(dir),
        seerr: {} as SeerrClient,
        requireAdmin: allow,
        requireAdminOrMod: allow,
      })
    );
    server = app.listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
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

    expect((await post('/api/downloads', { tmdbId: -1, format: 'movie', releaseId: 'r1' })).status).toBe(400);
    expect((await post('/api/downloads', { tmdbId: 1, format: 'book', releaseId: 'r1' })).status).toBe(400);
    expect((await post('/api/downloads', { tmdbId: 1, format: 'tv', season: null, releaseId: 'r1' })).status).toBe(400);
    expect((await post('/api/downloads', { tmdbId: 1, format: 'tv', season: 'abc', releaseId: 'r1' })).status).toBe(400);

    expect((await post('/api/downloads/free', { tmdbId: 0, format: 'movie' })).status).toBe(400);
    expect((await post('/api/downloads/free', { tmdbId: 1, format: 'tv', season: 0 })).status).toBe(400);
    expect((await post('/api/downloads/free', { tmdbId: 1, format: 'tv', season: 'NaN' })).status).toBe(400);
    expect((await post('/api/downloads/free', { tmdbId: 1, format: 'tv', season: -1 })).status).toBe(400);
    expect((await post('/api/downloads/free', { tmdbId: 1, format: 'tv', season: 1.5 })).status).toBe(400);
    expect((await post('/api/downloads/free', { tmdbId: 1, format: 'movie', season: 1 })).status).toBe(400);
  });

  it('treats season null on /free as deleting the whole title, not season 0', async () => {
    const res = await post('/api/downloads/free', { tmdbId: 42, format: 'tv', title: 'Show', season: null });
    expect(res.status).toBe(200);
    expect(remover.deleteTitle).toHaveBeenCalledWith(expect.objectContaining({ tmdbId: 42 }));
    expect(remover.deleteSeason).not.toHaveBeenCalled();
  });

  it('returns 404 when cancelling an unknown external download or missing library title', async () => {
    expect((await post('/api/downloads/missing-id/cancel', {})).status).toBe(404);
    expect((await post('/api/downloads/subtitles', { tmdbId: 99, format: 'movie' })).status).toBe(404);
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
      releaseId: 'expired',
      replace: true,
    });
    expect(res.status).toBe(404);
    expect(manager.forget).not.toHaveBeenCalled();
    expect(remover.clear).not.toHaveBeenCalled();
    expect(manager.start).not.toHaveBeenCalled();
  });

  it('clears external downloads before forgetting own download on replace', async () => {
    const order: string[] = [];
    manager.isRunning.mockReturnValue(true);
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
    remover.clear.mockImplementation(async () => {
      order.push('clear');
    });
    manager.forget.mockImplementation(async () => {
      order.push('forget');
    });
    manager.start.mockImplementation(async () => {
      order.push('start');
    });

    const res = await post('/api/downloads', {
      tmdbId: 5,
      format: 'tv',
      season: 1,
      releaseId: 'new-rel',
      replace: true,
    });
    expect(res.status).toBe(200);
    expect(order).toEqual(['clear', 'forget', 'start']);
  });
});
