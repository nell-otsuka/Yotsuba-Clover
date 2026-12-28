import fs from 'node:fs';
import { Server } from 'node:http';
import { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import express, { type RequestHandler } from 'express';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createLibraryRoutes } from '../routes/libraryRoutes.js';
import { JellyfinClient } from '../services/jellyfinClient.js';
import { readCatalogInput } from '../services/libraryItemMapper.js';
import { SeerrClient } from '../services/seerrClient.js';
import { type CatalogMediaEntry, CatalogStore } from '../store/catalogStore.js';
import { ServiceKeyLoader } from '../services/serviceKeyLoader.js';

const asCatalogBody = (value: unknown) => value as Partial<CatalogMediaEntry>;

describe('readCatalogInput', () => {
  it('rejects non-object inputs, blank or non-string id/title, and invalid category/format', () => {
    const valid = { id: 'tmdb-1', title: 'Frieren', category: 'anime', format: 'anime-series' };

    expect(readCatalogInput(undefined)).toBeNull();
    expect(readCatalogInput(asCatalogBody(null))).toBeNull();
    expect(readCatalogInput(asCatalogBody([]))).toBeNull();
    expect(readCatalogInput(asCatalogBody('bad'))).toBeNull();
    expect(readCatalogInput(asCatalogBody({ ...valid, id: '   ' }))).toBeNull();
    expect(readCatalogInput(asCatalogBody({ ...valid, id: 123 }))).toBeNull();
    expect(readCatalogInput(asCatalogBody({ ...valid, title: '   ' }))).toBeNull();
    expect(readCatalogInput(asCatalogBody({ ...valid, title: ['Frieren'] }))).toBeNull();
    expect(readCatalogInput(asCatalogBody({ ...valid, category: 'books' }))).toBeNull();
    expect(readCatalogInput(asCatalogBody({ ...valid, category: 1 }))).toBeNull();
    expect(readCatalogInput(asCatalogBody({ ...valid, format: 'ova' }))).toBeNull();
    expect(readCatalogInput(asCatalogBody({ ...valid, format: null }))).toBeNull();
  });

  it('guards non-string optional fields and filters non-string entries from genres/studios', () => {
    const parsed = readCatalogInput(
      asCatalogBody({
        id: '  tmdb-movie-99  ',
        title: '  Quiet Bay  ',
        category: 'movies',
        format: 'movie',
        releaseDate: 20240501,
        releaseStatus: { label: 'Released' },
        year: 2024,
        poster: 123,
        backdrop: ['bad'],
        overview: { text: 'nope' },
        studio: 42,
        originalTitle: false,
        genres: ['Drama', 123, null, 'Sci-Fi', { bad: true }],
        studios: ['Ghibli', undefined, 7, 'Madhouse'],
        tmdbId: 'not-a-number',
        rating: 'bad',
        runtimeMin: 'bad',
        episodesCount: '12',
        seasonsCount: NaN,
      })
    );

    expect(parsed).toEqual({
      id: 'tmdb-movie-99',
      tmdbId: 0,
      category: 'movies',
      format: 'movie',
      title: 'Quiet Bay',
      originalTitle: undefined,
      year: '',
      releaseDate: '',
      rating: 0,
      poster: '',
      backdrop: '',
      overview: '',
      genres: ['Drama', 'Sci-Fi'],
      runtimeMin: 0,
      episodesCount: undefined,
      seasonsCount: undefined,
      releaseStatus: 'Released',
      studio: '',
      studios: ['Ghibli', 'Madhouse'],
    });
  });
});

describe('POST /api/library/catalog validation', () => {
  let dir: string;
  let server: Server;
  let base: string;
  let catalog: CatalogStore;
  const allow: RequestHandler = (_req, _res, next) => next();

  beforeEach(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yotsuba-catalog-route-'));
    catalog = new CatalogStore(dir);
    const app = express();
    app.use(express.json());
    const keys = { getKeys: () => ({ jellyfin: '', seerr: '' }) } as ServiceKeyLoader;
    app.use(
      '/api/library',
      createLibraryRoutes({
        jellyfin: new JellyfinClient('http://jf.test'),
        seerr: new SeerrClient('http://seerr.test', keys),
        catalog,
        requireAuth: allow,
        requireAdmin: allow,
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

  const postCatalog = (body: unknown) =>
    fetch(`${base}/api/library/catalog`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });

  it('returns 400 for invalid category, format, id, or title', async () => {
    const valid = { id: 'tmdb-1', title: 'Show', category: 'tv', format: 'tv' };
    expect((await postCatalog({ ...valid, category: 'invalid' })).status).toBe(400);
    expect((await postCatalog({ ...valid, format: 'invalid' })).status).toBe(400);
    expect((await postCatalog({ ...valid, id: '   ' })).status).toBe(400);
    expect((await postCatalog({ ...valid, title: 123 })).status).toBe(400);
    expect((await postCatalog([])).status).toBe(400);
    expect(catalog.list()).toEqual([]);
  });

  it('sanitizes non-string optional fields and array entries instead of throwing 500', async () => {
    const res = await postCatalog({
      id: 'tmdb-tv-55',
      title: 'Harbour',
      category: 'tv',
      format: 'tv',
      releaseDate: 20250101,
      releaseStatus: ['Ended'],
      genres: ['Mystery', 99, null],
      studios: ['Studio A', { name: 'bad' }],
    });
    expect(res.status).toBe(201);
    const body = (await res.json()) as { item: CatalogMediaEntry };
    expect(body.item).toMatchObject({
      id: 'tmdb-tv-55',
      title: 'Harbour',
      releaseDate: '',
      releaseStatus: '',
      genres: ['Mystery'],
      studios: ['Studio A'],
    });
  });
});
