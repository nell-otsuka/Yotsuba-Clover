import express from 'express';
import type { AddressInfo } from 'node:net';
import { describe, expect, it, vi } from 'vitest';
import { createDiscoverRoutes } from '../routes/discoverRoutes.js';
import { executeDiscoverQuery, LibraryKeyCache, parseDiscoverQuery } from '../services/discoverQuery.js';
import type { DiscoverQueryDeps } from '../services/discoverQuery.js';
import type { DiscoverMediaDto } from '../services/seerrClient.js';

const session = { userId: 'u', jellyfinToken: 't' };
const EMPTY = { items: [], page: 1, totalPages: 1 };
const movie = (tmdbId: number, more = {}) =>
  ({ tmdbId, format: 'movie', category: 'movies', ...more }) as DiscoverMediaDto;

function setUp({ hasAnime = true, inLibrary = [] as string[] } = {}) {
  const seerr = { discover: vi.fn(async () => EMPTY), search: vi.fn(async () => EMPTY) };
  const anime = {
    list: vi.fn(async () => EMPTY),
    findEntries: vi.fn(async () => [7, 8]),
    findTitle: vi.fn(async (id: number) => (id === 5 ? 'tv:50' : null)),
  };
  const deps = {
    seerr,
    anime,
    animeIds: { load: async () => {}, has: (key: string) => key === 'movie:3' },
    history: { listIds: async () => [1, 2] },
  } as unknown as DiscoverQueryDeps;
  const keys = { load: async () => new Set(inLibrary), hasAnime: async () => hasAnime };
  const run = (raw: Record<string, unknown>) =>
    executeDiscoverQuery(deps, keys as unknown as LibraryKeyCache, parseDiscoverQuery(raw), session);
  /** Which of these the open tab leaves out. */
  const hidden = (items: DiscoverMediaDto[]) => {
    const [, , options] = seerr.discover.mock.calls[0] as unknown as [
      string, number, { exclude: (item: DiscoverMediaDto) => boolean },
    ];
    return items.filter(options.exclude).map((item) => item.tmdbId);
  };
  return { deps, seerr, anime, run, hidden };
}

describe('Discover', () => {
  it('asks AniList for anime and TMDB for the rest', async () => {
    const { run, seerr, anime } = setUp();
    await run({ tab: 'anime', q: 'fox' });
    expect(anime.list).toHaveBeenCalledWith(1, expect.objectContaining({ query: 'fox', ids: undefined }));
    expect(seerr.search).not.toHaveBeenCalled();
    await run({ tab: 'old', q: '' });
    expect(seerr.discover).toHaveBeenCalledWith('movies', 1, expect.objectContaining({ sort: 'popular' }));
    expect(anime.list).toHaveBeenCalledTimes(1);
  });

  it('takes anime out of Movies, but only where anime has a place of its own', async () => {
    const items = [movie(1), movie(2, { category: 'anime', format: 'anime-movie' }), movie(3)];
    const own = setUp();
    await own.run({ tab: 'movies' });
    expect(own.hidden(items)).toEqual([2, 3]);
    const without = setUp({ hasAnime: false });
    await without.run({ tab: 'movies' });
    expect(without.hidden(items)).toEqual([]);
  });

  it('leaves out what is in the library, also every entry of a series', async () => {
    const { run, hidden, anime } = setUp({ inLibrary: ['movie:1'] });
    await run({ tab: 'movies', library: 'not-in-library' });
    expect(hidden([movie(1), movie(4)])).toEqual([1]);
    await run({ tab: 'anime', library: 'not-in-library', list: 'PLANNING' });
    expect(anime.list).toHaveBeenCalledWith(1, expect.objectContaining({ ids: [1, 2], withoutIds: [7, 8] }));
  });

  it('has movies and TV shows together only for a search', async () => {
    const { run, seerr } = setUp();
    expect(await run({ tab: 'titles' })).toEqual(EMPTY);
    expect(seerr.discover).not.toHaveBeenCalled();
    await run({ tab: 'titles', q: 'fox' });
    expect(seerr.search).toHaveBeenCalledTimes(1);
  });
});

it('tells the title of an anime', async () => {
  const { deps, anime } = setUp();
  const app = express();
  app.use(createDiscoverRoutes({ ...deps, requireAdminOrMod: (_req, _res, next) => next() }));
  const server = app.listen(0, '127.0.0.1');
  await new Promise((done) => server.once('listening', done));
  const ask = async (id: string) => {
    const { port } = server.address() as AddressInfo;
    const res = await fetch(`http://127.0.0.1:${port}/anime/${id}/title`);
    return { status: res.status, body: await res.json() };
  };
  try {
    expect(await ask('5')).toEqual({ status: 200, body: { titleKey: 'tv:50' } });
    expect(await ask('6')).toEqual({ status: 200, body: { titleKey: null } });
    expect((await ask('nope')).status).toBe(400);
    anime.findTitle.mockRejectedValue(new Error('AniList does not answer'));
    expect(await ask('5')).toEqual({ status: 502, body: { error: 'AniList does not answer' } });
  } finally {
    await new Promise((done) => server.close(done));
  }
});
