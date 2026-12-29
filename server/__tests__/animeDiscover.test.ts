import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { endAniListBreak } from '../services/anilistRequest.js';
import { AnimeDiscover, buildAnimeFilters } from '../services/animeDiscover.js';

const entry = (id: number, more: object = {}) => ({
  id,
  format: 'TV',
  title: { romaji: `Name ${id}`, english: null, native: null },
  startDate: { year: 2020, month: 1, day: 5 },
  status: 'FINISHED',
  averageScore: 81,
  genres: ['Drama'],
  coverImage: { extraLarge: `cover-${id}` },
  bannerImage: null,
  ...more,
});
const answer = (media: unknown[], hasNextPage = false) =>
  Response.json({ data: { Page: { media, pageInfo: { hasNextPage } } } });

/** 1 and 2 are seasons of one series, 3 is a movie, 9 is in no list. */
const TITLES: Record<number, string> = { 1: 'tv:10', 2: 'tv:10', 3: 'movie:30' };
const animeIds = {
  load: async () => {},
  listEntries: (key: string) =>
    Object.keys(TITLES).map(Number).filter((id) => TITLES[id] === key),
};

const get = (id: number) => (TITLES[id] ? ({ key: TITLES[id], source: 'list' } as const) : null);

describe('Discover for anime', () => {
  const fetchMock = vi.fn<(url: string, init?: { body?: string }) => Promise<Response>>();
  let discover: AnimeDiscover;
  beforeEach(() => {
    endAniListBreak();
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
    discover = new AnimeDiscover(animeIds, { get, find: async (id) => get(id) });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('asks AniList for order, status and season', () => {
    const today = '2026-04-10';
    expect(buildAnimeFilters({}, today)).toEqual({ sort: ['TRENDING_DESC', 'POPULARITY_DESC'] });
    expect(buildAnimeFilters({ sort: 'newest' }, today)).toEqual({
      sort: ['START_DATE_DESC'],
      status_in: ['RELEASING', 'FINISHED', 'HIATUS'],
      startDate_greater: 19000101,
      startDate_lesser: 20260411,
    });
    expect(buildAnimeFilters({ sort: 'newest', status: 'upcoming' }, today)).toEqual({
      sort: ['START_DATE'],
      status: 'NOT_YET_RELEASED',
      startDate_greater: 20260409,
    });
    expect(buildAnimeFilters({ sort: 'rating', season: '2025-fall' }, today)).toEqual({
      sort: ['SCORE_DESC'],
      seasonYear: 2025,
      season: 'FALL',
      popularity_greater: 5000,
    });
  });

  it('shows a list and a search whole', () => {
    expect(buildAnimeFilters({ ids: [4, 5], sort: 'rating' })).toEqual({
      sort: ['SCORE_DESC'],
      id_in: [4, 5],
    });
    expect(buildAnimeFilters({ query: ' Paper  Fox', sort: 'newest', withoutIds: [7] })).toEqual({
      sort: ['SEARCH_MATCH'],
      search: 'paper fox',
      id_not_in: [7],
    });
  });

  it('has a card for every entry, one question for a page, and keeps the answer', async () => {
    fetchMock.mockResolvedValue(answer([entry(1), entry(3, { format: 'MOVIE' }), entry(9)], true));
    const { items, totalPages } = await discover.list(1, {});
    expect(totalPages).toBe(2);
    expect(items).toMatchObject([
      {
        id: 'anilist-1',
        title: 'Name 1',
        poster: 'cover-1',
        rating: 8.1,
        tmdbId: 10,
        anilist: { id: 1, titleKey: 'tv:10', isShared: true },
      },
      { format: 'anime-movie', anilist: { id: 3, titleKey: 'movie:30', isShared: false } },
      { tmdbId: 0, anilist: { id: 9, isShared: false } },
    ]);
    await discover.list(1, {});
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('does not ask for an empty list', async () => {
    expect(await discover.list(1, { ids: [] })).toEqual({ items: [], page: 1, totalPages: 1 });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('knows all entries of a title', async () => {
    expect(await discover.findEntries(['movie:30', 'tv:10', 'tv:99'])).toEqual([1, 2, 3]);
  });

  it('knows the title an entry belongs to', async () => {
    expect(await discover.findTitle(2)).toBe('tv:10');
    expect(await discover.findTitle(9)).toBeNull();
  });

  it('shows entries as cards where the library does', async () => {
    fetchMock.mockImplementation(async () => answer([entry(1), entry(3, { format: 'MOVIE' })]));
    const cards = new AnimeDiscover(animeIds, { get, find: async (id) => get(id) }, (format) => format === 'anime-series');
    const { items } = await cards.list(1, {});
    expect(items.map(({ id, entryId, tmdbId, anilist }) => [id, entryId, tmdbId, anilist?.id])).toEqual([
      ['al-1', 1, 10, undefined], ['anilist-3', undefined, 30, 3],
    ]);
  });
});
