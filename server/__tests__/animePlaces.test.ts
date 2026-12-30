import express, { type RequestHandler } from 'express';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { createAnimeRoutes } from '../routes/animeRoutes.js';
import type { AnimeIds } from '../services/animeIds.js';
import { type ListSite, type RawAnimeList, readAnimeList } from '../services/animeList.js';
import { placeSeries } from '../services/animePlaces.js';
import { AnimeSeries } from '../services/animeSeries.js';
import type { JellyfinClient } from '../services/jellyfinClient.js';

const season = (number: number, count: number) =>
  Array.from({ length: count }, (_, i) => ({ season: number, number: i + 1 }));

const entriesOf = (raw: RawAnimeList) =>
  Object.entries(readAnimeList(raw)).map(([id, { places }]) => ({ id: Number(id), places }));

function place(raw: RawAnimeList, episodes: { season: number; number: number }[]) {
  const placed = placeSeries({ site: 'tvdb', id: 5 }, episodes, entriesOf(raw));
  const nameOf = (e: { season: number; number: number }) => `${e.season}x${e.number}`;
  return {
    owners: Object.fromEntries(
      [...placed.owners].map(([e, { id, first, last }]) => [nameOf(e), first === last ? [id, first] : [id, first, last]])
    ),
    unplaced: placed.unplaced.map(nameOf),
    specials: placed.specials.map(nameOf),
    doubled: placed.doubled.map(({ episode, ids }) => [nameOf(episode), ids]),
  };
}

describe('placeSeries', () => {
  it('divides a season with two halves, and says what nobody has', () => {
    const raw = {
      'anilist:1': { 'tvdb_show:5:s1': { '1-2': '1-2' }, 'tmdb_show:5:s1': { '1-4': '1-4' } },
      'anilist:2': { 'tvdb_show:5:s1': { '1': '3' } },
      'anilist:3': { 'tvdb_show:6:s1': { '1-4': '1-4' } },
    };
    expect(place(raw, [...season(1, 4), ...season(0, 1)])).toEqual({
      owners: { '1x1': [1, 1], '1x2': [1, 2], '1x3': [2, 1] },
      unplaced: ['1x4'],
      specials: ['0x1'],
      doubled: [],
    });
  });

  it('counts on through all seasons of a long series, and stops where another entry starts', () => {
    const raw = {
      'anilist:1': { 'tvdb_show:5:s1': { '1-2': '1-2' }, 'tvdb_show:5:s2': { '3-': '1-' } },
      'anilist:2': { 'tvdb_show:5:s2': { '1-': '3-' } },
      'anilist:3': { 'tvdb_show:5:s2': { '1': '5' } },
    };
    expect(place(raw, season(2, 6)).owners).toEqual({
      '2x1': [1, 3], '2x2': [1, 4], '2x3': [2, 1], '2x4': [2, 2], '2x5': [3, 1], '2x6': [2, 4],
    });
  });

  it('places episodes that are cut differently or stand apart', () => {
    const raw = {
      'anilist:1': { 'tvdb_show:5:s1': { '1-4': '1-2' }, 'tvdb_show:5:s2': { '5-6': '1-4' } },
      'anilist:2': { 'tvdb_show:5:s0': { '1-3': '2,4-5' } },
    };
    expect(place(raw, [...season(0, 5), ...season(1, 2), ...season(2, 4)])).toEqual({
      owners: {
        '1x1': [1, 1, 2], '1x2': [1, 3, 4],
        '2x1': [1, 5], '2x2': [1, 5], '2x3': [1, 6], '2x4': [1, 6],
        '0x2': [2, 1], '0x4': [2, 2], '0x5': [2, 3],
      },
      unplaced: [],
      specials: ['0x1', '0x3'],
      doubled: [],
    });
  });

  it('takes the regular episode when it is listed as a special too', () => {
    const raw = {
      'anilist:1': { 'tvdb_show:5:s0': { '1': '1' }, 'tvdb_show:5:s1': { '1-2': '1-2' } },
    };
    const both = place(raw, [...season(0, 1), ...season(1, 2)]);
    expect(both.owners).toEqual({ '1x1': [1, 1], '1x2': [1, 2] });
    expect(both.specials).toEqual(['0x1']);
    expect(place(raw, season(0, 1)).owners).toEqual({ '0x1': [1, 1] });
  });

  it('says when two entries have the same episode', () => {
    const all = { 'tvdb_show:5:s1': { '1': '1' } };
    expect(place({ 'anilist:1': all, 'anilist:2': all }, season(1, 1))).toMatchObject({
      owners: { '1x1': [1, 1] },
      doubled: [['1x1', [1, 2]]],
    });
  });
});

describe('the report of the library', () => {
  let server: Server;
  afterEach(() => new Promise((done) => server.close(done)));

  const list = readAnimeList({
    'anilist:1': { 'tvdb_show:5:s1': { '1-3': '1-3' } },
    'anilist:2': { 'tmdb_show:70:s1': { '1-2': '1-2' } },
  });
  const animeIds = {
    load: async () => undefined,
    listEntries: (key: string) => (key === 'movie:9' ? [3] : []),
    listByShow: (site: ListSite, show: number) =>
      Object.entries(list)
        .filter(([, { places }]) => places.some((p) => p.site === site && p.show === show))
        .map(([id, { places }]) => ({ id: Number(id), places })),
  } as unknown as AnimeIds;

  const episode = (SeriesId: string, IndexNumber: number, change = {}) => ({
    Id: `${SeriesId}-${IndexNumber}`, SeriesId, ParentIndexNumber: 1, IndexNumber, ...change,
  });

  async function read(getLibraryItems: (u: string, t: string, id: string) => Promise<object[]>) {
    const jellyfin = {
      getUserViews: async () => [
        { Id: 'a', Name: 'Anime' },
        { Id: 't', Name: 'Shows', CollectionType: 'tvshows' },
      ],
      getLibraryItems,
      getLibraryEpisodes: async () => [
        episode('fox', 1, { IndexNumberEnd: 2 }),
        episode('fox', 4),
        episode('fox', 3, { LocationType: 'Virtual' }),
        episode('owl', 1),
      ],
    } as unknown as JellyfinClient;
    const requireAdmin: RequestHandler = (req, _res, next) => {
      Object.assign(req, { session: { userId: 'u', jellyfinToken: 't' } });
      next();
    };
    const app = express();
    const links = { get: () => null, listOwn: () => [], findStart: () => undefined, getStart: () => undefined, setStart: (_id: number, _site: unknown, start: never) => start, pick: () => {} };
    const animeSeries = new AnimeSeries(animeIds, links, { get: () => undefined });
    app.use(createAnimeRoutes({
      jellyfin, animeIds, animeSeries, links, getLibraryUses: () => ({ a: 'anime' }), requireAdmin,
      library: { listRecommended: async () => [] }, seerr: { search: async () => ({ items: [], page: 1, totalPages: 1 }) as never }, requireAuth: requireAdmin,
    }));
    server = app.listen(0, '127.0.0.1');
    await new Promise((done) => server.once('listening', done));
    const res = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/report`);
    return { status: res.status, body: await res.json() };
  }

  it('lists what is installed and does not fit', async () => {
    const items: Record<string, object[]> = {
      a: [
        { Id: 'fox', Type: 'Series', Name: 'Paper Fox', ProviderIds: { Tvdb: '5', Tmdb: '50' } },
        { Id: 'owl', Type: 'Series', Name: 'Night Owl', ProviderIds: { Tvdb: '6', Tmdb: '70' } },
        { Id: 'm1', Type: 'Movie', Name: 'Paper Fox the Movie', ProviderIds: { Tmdb: '9' } },
        { Id: 'm2', Type: 'Movie', Name: 'Unknown Movie' },
      ],
      t: [{ Id: 'x', Type: 'Series', Name: 'Not Anime' }],
    };
    expect(await read(async (_u, _t, id) => items[id])).toEqual({
      status: 200,
      body: {
        series: [
          { title: 'Paper Fox', entries: [1], episodes: 3, unplaced: [{ season: 1, number: 4 }], specials: [], doubled: [] },
          { title: 'Night Owl', entries: [2], episodes: 1, unplaced: [], specials: [], doubled: [] },
        ],
        movies: [{ title: 'Paper Fox the Movie', entry: 3 }, { title: 'Unknown Movie', entry: null }],
      },
    });
  });

  it('does not call the library empty when Jellyfin does not answer', async () => {
    const { status } = await read(async () => Promise.reject(new Error('down')));
    expect(status).toBe(502);
  });
});
