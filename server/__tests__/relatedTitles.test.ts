import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AnimeIds, readAnimeIds, readPlaces } from '../services/animeIds.js';
import {
  AnimeRelations,
  pickSameSeries,
  rankAnime,
  RelatedTitles,
} from '../services/relatedTitles.js';

const entry = (
  relations: [string, number, string?][],
  recommended: [number, number, boolean?][]
): AnimeRelations => ({
  relations: {
    edges: relations.map(([relationType, id, format = 'TV']) => ({
      relationType,
      node: {
        id,
        type: 'ANIME',
        format,
        title: { romaji: `Entry ${id}`, english: null, native: null },
        startDate: { year: 2013, month: 10, day: 26 },
      },
    })),
  },
  recommendations: {
    nodes: recommended.map(([rating, id, isAdult = false]) => ({
      rating,
      mediaRecommendation: { id, isAdult },
    })),
  },
});
const title = (tmdbId: number, format = 'anime-series', releaseDate = '') =>
  ({ tmdbId, format, releaseDate, title: `T${tmdbId}` }) as never;

const SOURCE = [
  { anilist_id: 10, themoviedb_id: { tv: 1 } },
  { anilist_id: 11, themoviedb_id: { tv: 1 } },
  { anilist_id: 12, themoviedb_id: { movie: [5, 6] } },
  { anilist_id: 20, themoviedb_id: { tv: 2 } },
  { anilist_id: 30, themoviedb_id: { tv: 3 } },
  { anilist_id: 40, themoviedb_id: { tv: 4 } },
  { anilist_id: 99 },
];

const folders: string[] = [];
const makeIds = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yotsuba-ids-'));
  folders.push(dir);
  return { ids: new AnimeIds(dir), dir };
};

describe('related titles', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    for (const dir of folders.splice(0)) fs.rmSync(dir, { recursive: true });
  });

  it('knows every season of a title by its ids', () => {
    expect(readAnimeIds(SOURCE)).toEqual({
      'tv:1': [10, 11],
      'movie:5': [12],
      'tv:2': [20],
      'tv:3': [30],
      'tv:4': [40],
    });
  });

  it('knows the season of an entry, also when two sites count differently', () => {
    expect(
      readPlaces([
        { anilist_id: 1, season: { tvdb: 2, tmdb: 2 } },
        { anilist_id: 2, season: { tvdb: 3, tmdb: 1 }, episode_offset: { tmdb: 47 } },
        { anilist_id: 3 },
      ])
    ).toEqual({
      1: [{ season: 2, offset: 0 }],
      2: [
        { season: 3, offset: 0 },
        { season: 1, offset: 47 },
      ],
    });
  });

  it('puts more votes first, and lifts what both sources recommend', () => {
    const find = (id: number) => (id < 20 ? 'tv:1' : id === 99 ? undefined : `tv:${id / 10}`);
    const ranked = rankAnime(
      'tv:1',
      [
        entry(
          [
            ['SEQUEL', 11],
            ['CHARACTER', 40],
            ['SIDE_STORY', 50],
          ],
          [
            [100, 20],
            [90, 30],
          ]
        ),
        entry(
          [['PREQUEL', 10]],
          [
            [100, 10],
            [60, 20],
            [500, 60, true],
            [5, 70],
            [0, 80],
            [9, 99],
          ]
        ),
      ],
      ['tv:3', 'tv:9'],
      find
    );
    expect(ranked).toEqual({
      series: ['tv:5'],
      movies: [],
      recommended: ['tv:3', 'tv:2', 'tv:7', 'tv:9'],
    });
  });

  it('keeps the closest titles of a long series in the order they came out', () => {
    const all = Array.from({ length: 20 }, (_, i) => ({ releaseDate: `${2000 + i}-05-01` }));
    const picked = pickSameSeries([{ releaseDate: '' }, ...all].reverse(), '2010-05-01');
    expect(picked).toHaveLength(8);
    expect(picked[0].releaseDate! < '2010' && picked[7].releaseDate! > '2010').toBe(true);
    expect(picked).toEqual(
      [...picked].sort((a, b) => a.releaseDate!.localeCompare(b.releaseDate!))
    );
  });

  it('starts with the same series and leaves out what is not anime', async () => {
    const fetchMock = vi.fn(async (url: string) =>
      Response.json(
        url.includes('anilist')
          ? {
              data: {
                Page: {
                  media: [
                    entry(
                      // One movie has no link, the other is said to be part of the series
                      [
                        ['SEQUEL', 12, 'MOVIE'],
                        ['SEQUEL', 98, 'MOVIE'],
                        ['ALTERNATIVE', 11, 'MOVIE'],
                      ],
                      [
                        [50, 20],
                        [40, 30],
                      ]
                    ),
                  ],
                },
              },
            }
          : SOURCE
      )
    );
    vi.stubGlobal('fetch', fetchMock);
    const { ids, dir } = makeIds();
    const seerr = {
      isOn: true,
      getTitle: vi.fn(async (type: string, id: number) =>
        id === 3 ? null : title(id, type === 'movie' ? 'anime-movie' : 'anime-series')
      ),
      getRecommended: vi.fn(async () => [title(700, 'tv'), title(4)]),
      getSameCollection: vi.fn(async (id: number) =>
        id === 5 ? [title(5, 'anime-movie'), title(6, 'anime-movie')] : []
      ),
      search: vi.fn(async (name: string) => ({
        items: [
          title(80, 'anime-movie', '2010-01-01'),
          title(name === 'Entry 98' ? 81 : 82, 'anime-movie', '2013-10-25'),
        ],
      })) as never,
    };
    const related = new RelatedTitles(seerr, ids);
    const found = await related.list('tv', 1);
    expect(found.map((t) => t.key)).toEqual([
      'movie:81',
      'movie:82',
      'movie:5',
      'movie:6',
      'tv:2',
      'tv:3',
      'tv:4',
    ]);
    expect(found.find((t) => t.key === 'tv:3')).toEqual({ key: 'tv:3' });

    await related.list('tv', 1);
    expect(seerr.getRecommended).toHaveBeenCalledTimes(1);

    // The list is read from the disk after a restart
    fetchMock.mockClear();
    expect(await new AnimeIds(dir).findEntries('tv:1')).toEqual([10, 11]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('finds an anime movie on AniList by its name and day when it is not in the list', async () => {
    const movie = (id: number) => entry([['SEQUEL', id]], []).relations.edges[0].node;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: { body: string }) => {
        if (!url.includes('anilist')) return Response.json(SOURCE);
        const { variables } = JSON.parse(init!.body) as { variables: { after?: number } };
        const named = { ...movie(98), title: { romaji: 'x', english: 'T50 Movie', native: null } };
        const media = variables.after ? [movie(97), named] : [entry([], [[5, 20]])];
        return Response.json({ data: { Page: { media } } });
      })
    );
    const seerr = {
      isOn: true,
      getTitle: async (_type: string, id: number) =>
        ({
          ...(title(id, 'anime-movie', '2013-10-26') as object),
          category: 'anime',
        }) as never,
      getRecommended: async () => [],
      getSameCollection: async () => [],
      search: vi.fn(),
    };
    const found = await new RelatedTitles(seerr, makeIds().ids).list('movie', 50);
    expect(found.map((t) => t.key)).toEqual(['tv:2']);
  });

  it('asks again when a source did not answer, and works with the others until then', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('', { status: 500 }))
    );
    const { ids } = makeIds();
    const getRecommended = vi.fn(async () => [title(8, 'movie')]);
    const getSameCollection = vi
      .fn()
      .mockRejectedValueOnce(new Error('down'))
      .mockResolvedValue([title(7, 'movie', '2001-01-01'), title(9, 'movie', '2003-01-01')]);
    const seerr = {
      isOn: true,
      getTitle: async () => null,
      getRecommended,
      getSameCollection,
      search: vi.fn(),
    };
    const related = new RelatedTitles(seerr, ids);
    expect((await related.list('movie', 7)).map((t) => t.key)).toEqual(['movie:8']);
    expect((await related.list('movie', 7)).map((t) => t.key)).toEqual(['movie:9', 'movie:8']);
  });
});
