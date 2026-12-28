import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { areNamesClose } from '../services/anilistPublic.js';
import { AnimeDiscover, buildAnimeFilters, listAnimeGenres } from '../services/animeDiscover.js';
import {
  AnimeGenreStore,
  readGenres,
  TaggedEntry,
  withAnimeGenres,
} from '../store/animeGenreStore.js';

const tag = (name: string, rank: number, more: object = {}) => ({
  name,
  rank,
  category: 'Theme-Other',
  isGeneralSpoiler: false,
  isMediaSpoiler: false,
  isAdult: false,
  ...more,
});
const entry = (id: number, more: Partial<TaggedEntry> = {}): TaggedEntry => ({
  id,
  format: 'TV',
  popularity: 10,
  episodes: 12,
  startDate: { year: 2020, month: 1, day: 5 },
  endDate: { year: 2020, month: 3, day: 22 },
  genres: ['Drama'],
  tags: [],
  ...more,
});
const answer = (media: unknown[], hasNextPage = false) =>
  Response.json({ data: { Page: { media, pageInfo: { hasNextPage } } } });
const variablesOf = (init?: { body?: string }) =>
  (JSON.parse(init!.body!) as { variables: Record<string, unknown> }).variables;

describe('genres of anime', () => {
  let dir: string;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yotsuba-genres-'));
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    fs.rmSync(dir, { recursive: true });
  });

  it('are those of the main entry, with the tags that fit best and spoil nothing', () => {
    const genres = readGenres([
      entry(1, { format: 'SPECIAL', popularity: 99, genres: ['Comedy'] }),
      entry(2, {
        popularity: 50,
        genres: ['Slice of Life', 'Music'],
        tags: [
          tag('Camping', 80),
          tag('Iyashikei', 95),
          tag('Travel', 40),
          tag('Twist', 90, { isMediaSpoiler: true }),
          tag('Death', 90, { isGeneralSpoiler: true }),
          tag('Kuudere', 99, { category: 'Cast-Traits' }),
          tag('CGI', 99, { category: 'Technical' }),
          tag('Music', 99),
        ],
      }),
      entry(3, { genres: ['Horror'] }),
    ]);
    expect(genres).toEqual(['Slice of Life', 'Music', 'Iyashikei', 'Camping']);
    expect(readGenres([])).toEqual([]);
  });

  it('replace the ones of TMDB, which are kept, and only for anime', () => {
    const anime = { category: 'anime', genres: ['Animation', 'Drama'] };
    expect(withAnimeGenres(anime, ['Mecha'])).toEqual({
      category: 'anime',
      genres: ['Mecha'],
      tmdbGenres: ['Drama'],
    });
    expect(withAnimeGenres(anime, undefined).genres).toEqual(['Drama']);
    const film = { category: 'movies', genres: ['Animation'] };
    expect(withAnimeGenres(film, ['Mecha'])).toBe(film);
  });

  it('are asked once for all titles, and again after AniList did not answer', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const now = vi.spyOn(Date, 'now');
    const start = Date.UTC(2026, 0, 1);
    now.mockReturnValue(start);
    const fetchMock = vi.fn(async (_url: string, init?: { body?: string }) =>
      answer((variablesOf(init).ids as number[]).map((id) => entry(id)))
    );
    fetchMock.mockResolvedValueOnce(new Response('', { status: 429 }));
    vi.stubGlobal('fetch', fetchMock);
    const ids: Record<string, number[]> = { 'tv:1': [10, 11], 'tv:2': [20] };
    const animeIds = { findEntries: async (key: string) => ids[key] ?? [] };
    const store = new AnimeGenreStore(dir, animeIds);
    const titles = ['tv:1', 'tv:2', 'tv:3'].map((key) => ({ key, title: key }));

    await store.refresh(titles, 1000);
    expect(store.get('tv:1')).toBeUndefined();
    await store.refresh(titles, 1000);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    now.mockReturnValue(start + 6 * 60_000);
    await store.refresh(titles, 1000);
    expect(variablesOf(fetchMock.mock.calls[1][1])).toEqual({ ids: [10, 11, 20] });
    expect(store.get('tv:1')).toEqual(['Drama']);
    expect(store.get('tv:3')).toBeUndefined();

    await new AnimeGenreStore(dir, animeIds).refresh(titles, 1000);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('are read again when they were saved without the episodes of their entries', async () => {
    const saved = { 'tv:1': { genres: ['Mecha'], at: new Date().toISOString() } };
    fs.writeFileSync(path.join(dir, 'anime-genres.json'), JSON.stringify(saved));
    const fetchMock = vi.fn(async () => answer([entry(10)]));
    vi.stubGlobal('fetch', fetchMock);
    const store = new AnimeGenreStore(dir, { findEntries: async () => [10] });
    expect(store.get('tv:1')).toEqual(['Mecha']);
    expect(store.getRuns('tv:1')).toBeUndefined();

    await store.refresh([{ key: 'tv:1', title: 'One' }], 1000);
    const runs = [{ format: 'TV', episodes: 12, start: '2020-01-05', end: '2020-03-22' }];
    expect(store.getRuns('tv:1')).toEqual(runs);
    await store.refresh([{ key: 'tv:1', title: 'One' }], 1000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('stores movie titles and air dates on MOVIE entries for specials filtering', async () => {
    const fetchMock = vi.fn(async () =>
      answer([
        entry(10, { format: 'TV' }),
        entry(20, {
          format: 'MOVIE',
          title: { romaji: 'Hoshi no Tabi', english: 'Starlight Journey' },
          startDate: { year: 2021, month: 6, day: 15 },
          endDate: { year: 2021, month: 6, day: 15 },
        }),
      ])
    );
    vi.stubGlobal('fetch', fetchMock);
    const store = new AnimeGenreStore(dir, { findEntries: async () => [10, 20] });
    await store.refresh([{ key: 'tv:5', title: 'Starlight' }], 1000);
    expect(store.getMovies('tv:5')).toEqual([
      { titles: ['Hoshi no Tabi', 'Starlight Journey'], airDate: '2021-06-15' },
    ]);
    expect(store.getMovies('tv:99')).toEqual([]);
  });

  it('discovers multi-hop related MOVIE entries without polluting runs', async () => {
    const tvEntry = entry(10, {
      format: 'TV',
      relations: {
        edges: [
          {
            relationType: 'SEQUEL',
            node: {
              id: 30,
              type: 'ANIME',
              format: 'MOVIE',
              title: { romaji: 'Film Part 3', english: 'Film Part Three' },
              startDate: { year: 2022, month: 3, day: 1 },
            },
          },
        ],
      },
    });
    const movie3 = entry(30, {
      format: 'MOVIE',
      title: { romaji: 'Film Part 3', english: 'Film Part Three' },
      startDate: { year: 2022, month: 3, day: 1 },
      relations: {
        edges: [
          {
            relationType: 'PREQUEL',
            node: {
              id: 20,
              type: 'ANIME',
              format: 'MOVIE',
              title: { romaji: 'Film Part 2', english: 'Film Part Two' },
              startDate: { year: 2021, month: 6, day: 1 },
            },
          },
        ],
      },
    });
    const movie2 = entry(20, {
      format: 'MOVIE',
      title: { romaji: 'Film Part 2', english: 'Film Part Two' },
      startDate: { year: 2021, month: 6, day: 1 },
      relations: {
        edges: [
          {
            relationType: 'PREQUEL',
            node: {
              id: 15,
              type: 'ANIME',
              format: 'MOVIE',
              title: { romaji: 'Film Part 1', english: 'Film Part One' },
              startDate: { year: 2020, month: 9, day: 1 },
            },
          },
        ],
      },
    });
    const byId = new Map<number, TaggedEntry>([
      [10, tvEntry],
      [30, movie3],
      [20, movie2],
    ]);
    const fetchMock = vi.fn(async (_url: string, init?: { body?: string }) =>
      answer((variablesOf(init).ids as number[]).flatMap((id) => byId.get(id) ?? []))
    );
    vi.stubGlobal('fetch', fetchMock);

    const store = new AnimeGenreStore(dir, { findEntries: async () => [10] });
    await store.refresh([{ key: 'tv:7', title: 'Series Seven' }], 1000);

    expect(store.getRuns('tv:7')).toEqual([
      { format: 'TV', episodes: 12, start: '2020-01-05', end: '2020-03-22' },
    ]);
    expect(store.getMovies('tv:7')).toEqual([
      { titles: ['Film Part 3', 'Film Part Three'], airDate: '2022-03-01' },
      { titles: ['Film Part 2', 'Film Part Two'], airDate: '2021-06-01' },
      { titles: ['Film Part 1', 'Film Part One'], airDate: '2020-09-01' },
    ]);
  });

  it('tells which titles got other movies, and only those', async () => {
    const movie = entry(20, {
      format: 'MOVIE',
      title: { romaji: 'Hoshi no Tabi', english: 'Starlight Journey' },
      startDate: { year: 2021, month: 6, day: 15 },
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init?: { body?: string }) =>
        answer((variablesOf(init).ids as number[]).map((id) => (id === 20 ? movie : entry(id))))
      )
    );
    const ids: Record<string, number[]> = { 'tv:5': [10, 20], 'tv:6': [30] };
    const onChange = vi.fn();
    const store = new AnimeGenreStore(dir, { findEntries: async (key) => ids[key] }, onChange);
    await store.refresh(['tv:5', 'tv:6'].map((key) => ({ key, title: key })), 1000);
    expect(onChange).toHaveBeenCalledExactlyOnceWith(['tv:5']);
  });

  it('refreshes cached tv entries saved without movies', async () => {
    const saved = {
      'tv:8': {
        genres: ['Drama'],
        runs: [{ format: 'TV', episodes: 12, start: '2020-01-05', end: '2020-03-22' }],
        at: new Date().toISOString(),
      },
    };
    fs.writeFileSync(path.join(dir, 'anime-genres.json'), JSON.stringify(saved));
    const fetchMock = vi.fn(async () => answer([entry(10)]));
    vi.stubGlobal('fetch', fetchMock);
    const store = new AnimeGenreStore(dir, { findEntries: async () => [10] });

    await store.refresh([{ key: 'tv:8', title: 'Cached Show' }], 1000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(store.getMovies('tv:8')).toEqual([]);

    await store.refresh([{ key: 'tv:8', title: 'Cached Show' }], 1000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe('Names of the same anime', () => {
  it('are close when they share a big part, whatever is around it', () => {
    expect(areNamesClose('映画『星の灯台 -また明日-』', '星の灯台：また明日')).toBe(true);
    expect(areNamesClose('The Lamp Diaries: Lost Stage', 'The Lamp Diaries: Late Light')).toBe(
      true
    );
    expect(areNamesClose('Harbor Lights', 'The Lamp Diaries')).toBe(false);
    expect(areNamesClose('', 'The Lamp Diaries')).toBe(false);
    expect(areNamesClose(null, undefined)).toBe(false);
  });
});

describe('Discover by the genres of anime', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('asks AniList for genres, tags, days and status', () => {
    const today = '2026-04-10';
    expect(buildAnimeFilters({ genre: 'Mecha', sort: 'popular' }, today)).toEqual({
      genre: 'Mecha',
      sort: 'POPULARITY_DESC',
    });
    expect(buildAnimeFilters({ genre: 'Isekai' }, today)).toEqual({
      tag: 'Isekai',
      minimumTagRank: 75,
      sort: 'START_DATE_DESC',
      startDate_lesser: 20260411,
    });
    expect(buildAnimeFilters({ genre: 'Isekai', status: 'upcoming' }, today)).toMatchObject({
      sort: 'START_DATE',
      status: 'NOT_YET_RELEASED',
    });
    expect(buildAnimeFilters({ genre: 'Drama', season: '2025' }, today)).toMatchObject({
      startDate_greater: 20241231,
      startDate_lesser: 20260101,
    });
    // A list is shown whole, with what is not out yet and what few people know
    expect(buildAnimeFilters({ ids: [4, 5], sort: 'newest' }, today)).toEqual({
      id_in: [4, 5],
      sort: 'START_DATE_DESC',
    });
    expect(buildAnimeFilters({ ids: [4], genre: 'All', sort: 'rating' }, today)).toEqual({
      id_in: [4],
      sort: 'SCORE_DESC',
    });
  });

  it('offers a genre that was chosen elsewhere too', () => {
    expect(listAnimeGenres('Rakugo')).toContain('Rakugo');
    expect(listAnimeGenres('Drama').filter((g) => g === 'Drama')).toHaveLength(1);
    expect(listAnimeGenres('All')).not.toContain('All');
  });

  it('shows a title once, in the season it began, and goes on page by page', async () => {
    const at = (id: number, year: number, format = 'TV') => ({
      id,
      format,
      title: { romaji: `Name ${id}`, english: null, native: null },
      startDate: { year, month: 1, day: 5 },
    });
    const pages = [
      [at(1, 2020), at(2, 2020), at(3, 2020, 'OVA'), at(7, 2020)],
      [at(4, 2020), at(5, 2020)],
      [at(6, 2020)],
    ];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init?: { body?: string }) => {
        const page = Number(variablesOf(init).page);
        return answer(pages[page - 1], page < pages.length);
      })
    );
    // 2 is a later season, 3 is an extra, 7 has no link, 4 is the same title as 1
    const titleOf: Record<number, string> = {
      1: 'tv:1',
      2: 'tv:2',
      4: 'tv:1',
      5: 'tv:5',
      6: 'movie:6',
    };
    const getTitle = vi.fn(
      async (type: string, id: number) =>
        ({
          id: `tmdb-${type}-${id}`,
          poster: 'p',
          releaseDate: id === 2 ? '2015-01-01' : '2020-01-07',
        }) as never
    );
    const animeIds = { load: async () => {}, findTitle: (id: number) => titleOf[id] };
    const search = vi.fn(async () => ({
      items: [
        { id: 'other', format: 'anime-series', title: 'Name 70', poster: 'p', releaseDate: '' },
        { id: 'new', format: 'anime-series', title: 'name 7!', poster: 'p', releaseDate: '' },
      ],
    }));
    const discover = new AnimeDiscover({ getTitle, search: search as never }, animeIds, 1);
    const first = await discover.list(1, { genre: 'Drama', sort: 'newest' });
    expect(first).toMatchObject({ page: 1, totalPages: 3, items: [{ id: 'tmdb-tv-1' }] });
    expect(await discover.list(2, { genre: 'Drama' })).toMatchObject({ items: [{ id: 'new' }] });
    expect(search).toHaveBeenCalledTimes(1);
    const last = await discover.list(4, { genre: 'Drama', sort: 'newest' });
    expect(last).toMatchObject({ page: 4, totalPages: 4, items: [{ id: 'tmdb-movie-6' }] });
    const beyond = await discover.list(9, { genre: 'Drama', sort: 'newest' });
    expect(beyond).toMatchObject({ page: 4, items: [{ id: 'tmdb-movie-6' }] });
    expect(getTitle.mock.calls.filter(([, id]) => id === 1)).toHaveLength(1);

    // On a list, a later season counts as well
    const planned = await discover.list(2, { ids: [1, 2], sort: 'newest' });
    expect(planned).toMatchObject({ items: [{ id: 'tmdb-tv-2' }] });
    vi.mocked(fetch).mockClear();
    expect(await discover.list(1, { ids: [] })).toMatchObject({ items: [], totalPages: 1 });
    expect(fetch).not.toHaveBeenCalled();
  });
});
