import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createLibraryRoutes } from '../routes/libraryRoutes.js';
import { TitleFactsStore } from '../store/titleFactsStore.js';
import { JellyfinClient } from '../services/jellyfinClient.js';
import { SeerrClient } from '../services/seerrClient.js';
import { ServiceKeyLoader } from '../services/serviceKeyLoader.js';
import { AddedDateStore } from '../store/addedDateStore.js';
import { CatalogStore } from '../store/catalogStore.js';

const tempDirs: string[] = [];
function makeTempDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yotsuba-added-dates-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    fs.rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe('AddedDateStore', () => {
  it('persists the original addedAt across reloads and repeated replacements', () => {
    const dir = makeTempDir();
    const store = new AddedDateStore(dir);

    expect(store.preserve('movie', 123, '2025-05-01T10:00:00.000Z')).toBe(
      '2025-05-01T10:00:00.000Z'
    );
    // Second replacement must keep the original timestamp, not overwrite it
    expect(store.preserve('movie', 123, '2026-04-01T10:00:00.000Z')).toBe(
      '2025-05-01T10:00:00.000Z'
    );

    const reloaded = new AddedDateStore(dir);
    expect(reloaded.get('movie', 123)).toBe('2025-05-01T10:00:00.000Z');
    expect(reloaded.getEntry('movie', 123)).toEqual({ addedAt: '2025-05-01T10:00:00.000Z' });
  });

  it('keeps the earliest addedAt, updates sourceJellyfinId, and loads legacy string entries', () => {
    const dir = makeTempDir();
    fs.writeFileSync(
      path.join(dir, 'added-dates.json'),
      JSON.stringify({ 'movie:11': '2024-03-10T00:00:00.000Z' }),
      'utf8'
    );

    const store = new AddedDateStore(dir);
    expect(store.get('movie', 11)).toBe('2024-03-10T00:00:00.000Z');
    expect(store.getEntry('movie', 11)).toEqual({ addedAt: '2024-03-10T00:00:00.000Z' });

    expect(store.preserve('movie', 11, '2025-01-01T00:00:00.000Z', 'jf-old-1')).toBe(
      '2024-03-10T00:00:00.000Z'
    );
    expect(store.getEntry('movie', 11)).toEqual({
      addedAt: '2024-03-10T00:00:00.000Z',
      sourceJellyfinId: 'jf-old-1',
    });

    // Earlier timestamp wins and sourceJellyfinId updates
    expect(store.preserve('movie', 11, '2023-07-04T00:00:00.000Z', 'jf-old-2')).toBe(
      '2023-07-04T00:00:00.000Z'
    );
    const reloaded = new AddedDateStore(dir);
    expect(reloaded.getEntry('movie', 11)).toEqual({
      addedAt: '2023-07-04T00:00:00.000Z',
      sourceJellyfinId: 'jf-old-2',
    });
  });

  it('clears the preserved timestamp when a movie is uninstalled', () => {
    const dir = makeTempDir();
    const store = new AddedDateStore(dir);

    store.preserve('movie', 456, '2025-06-15T12:30:00.000Z');
    expect(store.remove('movie', 456)).toBe(true);
    expect(store.get('movie', 456)).toBeUndefined();

    const reloaded = new AddedDateStore(dir);
    expect(reloaded.get('movie', 456)).toBeUndefined();
  });

  it('applies preserved addedAt over Jellyfin DateCreated in GET /api/library', async () => {
    const dir = makeTempDir();
    const addedDates = new AddedDateStore(dir);
    addedDates.preserve('movie', 789, '2024-11-20T08:00:00.000Z');

    const jellyfin = {
      getUserViews: async () => [{ Id: 'v1', Name: 'Movies', CollectionType: 'movies' }],
      getLibraryItems: async () => [
        {
          Id: 'jf-new-id',
          Name: 'Replaced Movie',
          Type: 'Movie',
          DateCreated: '2026-12-17T18:00:00.000Z',
          ProviderIds: { Tmdb: '789' },
        },
      ],
      getLibraryEpisodes: async () => [],
    } as unknown as JellyfinClient;

    const app = express();
    app.use(
      '/api/library',
      createLibraryRoutes({
        jellyfin,
        catalog: new CatalogStore(dir),
        addedDates,
        facts: {
          refresh: async () => {},
          get: () => ({ rating: 8, episodes: { '1:1': '2024-01-06' } }),
        } as unknown as TitleFactsStore,
        seerr: {} as SeerrClient,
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

    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    try {
      const addr = server.address() as { port: number };
      const res = await fetch(`http://127.0.0.1:${addr.port}/api/library`);
      expect(res.status).toBe(200);
      const body = (await res.json()) as { items: Array<{ id: string; addedAt: string }> };
      expect(body.items).toHaveLength(1);
      // The app has its own form for episodes and cannot open a title with this one
      expect(body.items[0]).toMatchObject({ rating: 8 });
      expect(body.items[0]).not.toHaveProperty('episodes');
      expect(body.items[0].addedAt).toBe('2024-11-20T08:00:00.000Z');
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('writes preserved DateCreated back to Jellyfin via API key, dedupes in flight, and clears on success', async () => {
    const dir = makeTempDir();
    const addedDates = new AddedDateStore(dir);
    addedDates.preserve('movie', 789, '2024-11-20T08:00:00.000Z');

    let finishWrite!: (ok: boolean) => void;
    const setItemDateCreated = vi.fn(
      () =>
        new Promise<boolean>((resolve) => {
          finishWrite = resolve;
        })
    );

    const jellyfin = {
      getUserViews: async () => [{ Id: 'v1', Name: 'Movies', CollectionType: 'movies' }],
      getLibraryItems: async () => [
        {
          Id: 'jf-new-id',
          Name: 'Replaced Movie',
          Type: 'Movie',
          DateCreated: '2026-12-17T18:00:00.000Z',
          ProviderIds: { Tmdb: '789' },
        },
      ],
      getLibraryEpisodes: async () => [],
      setItemDateCreated,
    } as unknown as JellyfinClient;

    const keyLoader = {
      getKeys: () => ({ jellyfin: 'server-api-key' }),
    } as unknown as ServiceKeyLoader;

    const app = express();
    app.use(
      '/api/library',
      createLibraryRoutes({
        jellyfin,
        catalog: new CatalogStore(dir),
        addedDates,
        seerr: {} as SeerrClient,
        keyLoader,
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

    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    try {
      const addr = server.address() as { port: number };
      const [res1, res2] = await Promise.all([
        fetch(`http://127.0.0.1:${addr.port}/api/library`),
        fetch(`http://127.0.0.1:${addr.port}/api/library`),
      ]);
      expect(res1.status).toBe(200);
      expect(res2.status).toBe(200);
      expect(setItemDateCreated).toHaveBeenCalledTimes(1);
      expect(setItemDateCreated).toHaveBeenCalledWith(
        'server-api-key',
        'jf-new-id',
        '2024-11-20T08:00:00.000Z'
      );
      expect(addedDates.get('movie', 789)).toBe('2024-11-20T08:00:00.000Z');

      // Failed writeback keeps the entry for retry
      finishWrite(false);
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(addedDates.get('movie', 789)).toBe('2024-11-20T08:00:00.000Z');

      // Subsequent confirmed writeback removes the temporary entry
      setItemDateCreated.mockResolvedValueOnce(true);
      const res3 = await fetch(`http://127.0.0.1:${addr.port}/api/library`);
      expect(res3.status).toBe(200);
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(addedDates.get('movie', 789)).toBeUndefined();
      expect(new AddedDateStore(dir).get('movie', 789)).toBeUndefined();
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('skips syncing and removal for sourceJellyfinId or while a replacement is active', async () => {
    const dir = makeTempDir();
    const addedDates = new AddedDateStore(dir);
    addedDates.preserve('movie', 900, '2024-01-15T12:00:00.000Z', 'jf-source');

    let currentId = 'jf-source';
    let replacingActive = false;
    let finishWrite!: (ok: boolean) => void;
    const setItemDateCreated = vi.fn(
      () =>
        new Promise<boolean>((resolve) => {
          finishWrite = resolve;
        })
    );

    const app = express();
    app.use(
      '/api/library',
      createLibraryRoutes({
        jellyfin: {
          getUserViews: async () => [{ Id: 'v1', Name: 'Movies', CollectionType: 'movies' }],
          getLibraryItems: async () => [
            {
              Id: currentId,
              Name: 'Movie',
              Type: 'Movie',
              DateCreated: '2026-12-17T18:00:00.000Z',
              ProviderIds: { Tmdb: '900' },
            },
          ],
          getLibraryEpisodes: async () => [],
          setItemDateCreated,
        } as unknown as JellyfinClient,
        catalog: new CatalogStore(dir),
        addedDates,
        seerr: {} as SeerrClient,
        keyLoader: { getKeys: () => ({ jellyfin: 'server-api-key' }) } as unknown as ServiceKeyLoader,
        isReplacementActive: () => replacingActive,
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

    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    try {
      const addr = server.address() as { port: number };
      const url = `http://127.0.0.1:${addr.port}/api/library`;

      // Same sourceJellyfinId must never sync or self-destruct the entry
      const res1 = await fetch(url);
      expect(res1.status).toBe(200);
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(setItemDateCreated).not.toHaveBeenCalled();
      expect(addedDates.getEntry('movie', 900)?.sourceJellyfinId).toBe('jf-source');

      // Different ID while replacement is active must also skip syncing
      currentId = 'jf-replacement';
      replacingActive = true;
      await fetch(url);
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(setItemDateCreated).not.toHaveBeenCalled();
      expect(addedDates.get('movie', 900)).toBe('2024-01-15T12:00:00.000Z');

      // If replacement starts while sync is in flight, completion must not remove entry
      replacingActive = false;
      await fetch(url);
      expect(setItemDateCreated).toHaveBeenCalledTimes(1);
      expect(setItemDateCreated).toHaveBeenCalledWith(
        'server-api-key',
        'jf-replacement',
        '2024-01-15T12:00:00.000Z'
      );
      replacingActive = true;
      finishWrite(true);
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(addedDates.get('movie', 900)).toBe('2024-01-15T12:00:00.000Z');

      // Once inactive and different ID succeeds, the entry is cleared
      replacingActive = false;
      setItemDateCreated.mockResolvedValueOnce(true);
      await fetch(url);
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(addedDates.get('movie', 900)).toBeUndefined();
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
