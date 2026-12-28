import fs from 'node:fs';
import { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createLibraryRoutes } from '../routes/libraryRoutes.js';
import { JellyfinClient } from '../services/jellyfinClient.js';
import { SeerrClient } from '../services/seerrClient.js';
import { ServiceKeyLoader } from '../services/serviceKeyLoader.js';
import { CatalogStore } from '../store/catalogStore.js';
import { CastMemberDto } from '../types.js';

describe('cast fields stay identical for TMDB and Jellyfin', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('returns name, character and profile (or null) from TMDB and Jellyfin', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          id: 42,
          title: 'Spirited Away',
          releaseDate: '2001-07-20',
          credits: {
            cast: [
              { name: 'Rumi Hiiragi', character: 'Chihiro', profilePath: '/chihiro.jpg' },
              { name: 'Miyu Irino', character: '', profilePath: null },
            ],
          },
        }),
        { headers: { 'Content-Type': 'application/json' } }
      )
    );

    const keys = { getKeys: () => ({ seerr: 'sk' }) } as unknown as ServiceKeyLoader;
    const seerr = new SeerrClient('http://seerr:5055', keys);
    const tmdbDetail = await seerr.getMediaDetail('movie', 42);
    expect(tmdbDetail).not.toBeNull();
    vi.restoreAllMocks();

    expect(tmdbDetail!.cast).toEqual<CastMemberDto[]>([
      {
        name: 'Rumi Hiiragi',
        character: 'Chihiro',
        profile: 'https://image.tmdb.org/t/p/w185/chihiro.jpg',
      },
      {
        name: 'Miyu Irino',
        character: '',
        profile: null,
      },
    ]);

    // Compare exact property keys against Jellyfin library cast mapping
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yotsuba-cast-'));
    const jellyfin = {
      getUserViews: async () => [{ Id: 'v1', Name: 'Anime Movies', CollectionType: 'movies' }],
      getLibraryItems: async () => [
        {
          Id: 'jf1',
          Name: 'Spirited Away',
          Type: 'Movie',
          People: [
            { Id: 'p1', Name: 'Rumi Hiiragi', Role: 'Chihiro', Type: 'Actor', PrimaryImageTag: 'tag1' },
            { Id: 'p2', Name: 'Miyu Irino', Role: '', Type: 'Actor' },
          ],
        },
      ],
      getLibraryEpisodes: async () => [],
    } as unknown as JellyfinClient;

    const app = express();
    app.use((req, _res, next) => {
      (req as { session?: unknown }).session = { userId: 'u1', jellyfinToken: 'tok', isAdmin: true };
      next();
    });
    app.use(
      '/api/library',
      createLibraryRoutes({
        jellyfin,
        catalog: new CatalogStore(dir),
        seerr,
        requireAuth: (_req, _res, next) => next(),
        requireAdmin: (_req, _res, next) => next(),
      })
    );
    const server = app.listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    try {
      const port = (server.address() as AddressInfo).port;
      const res = await fetch(`http://127.0.0.1:${port}/api/library`);
      const body = (await res.json()) as { items: { cast: CastMemberDto[] }[] };
      const jfCast = body.items[0].cast;
      expect(jfCast).toEqual<CastMemberDto[]>([
        {
          name: 'Rumi Hiiragi',
          character: 'Chihiro',
          profile: '/api/library/image/p1/Primary?w=200&tag=tag1',
        },
        { name: 'Miyu Irino', character: '', profile: null },
      ]);
      expect(Object.keys(tmdbDetail!.cast[0]).sort()).toEqual(Object.keys(jfCast[0]).sort());
    } finally {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
