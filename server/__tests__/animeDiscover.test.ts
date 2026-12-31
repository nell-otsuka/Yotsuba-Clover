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

  describe('a search', () => {
    const named = (id: number, romaji: string, more = {}) =>
      entry(id, { title: { romaji, english: null, native: null }, popularity: 1, ...more });
    const day = (year: number) => ({ startDate: { year, month: 1, day: 1 } });
    const best = named(1, 'Paperfox Story', { popularity: 90, ...day(2010) });
    const rest = [named(5, 'Stories Off', day(2013)), named(2, 'Nightstory', day(2012)), named(1, 'Paperfox Story', day(2010))];
    const other = named(40, 'Owl Story');
    const find = vi.fn(async () => [1, 2, 5]);
    const search = (page: number, options: object = {}) =>
      new AnimeDiscover(animeIds, { get, find: async (id) => get(id) }, undefined, { find })
        .list(page, { query: 'story', ...options })
        .then(({ items }) => items.map(({ title }) => title));
    const askedIds = () => fetchMock.mock.calls.flatMap(([, init]) => {
      const { variables } = JSON.parse(init!.body!);
      return variables.search ? [] : [variables.id_in];
    });

    beforeEach(() => {
      find.mockClear();
      fetchMock.mockImplementation(async (_url, init) => {
        const { variables } = JSON.parse(init!.body!);
        if (!variables.search) return answer(rest.filter(({ id }) => variables.id_in.includes(id)));
        if (variables.page > 1) return answer([rest[1], named(41, 'Fox Story')]);
        return answer((variables.id_not_in ?? []).includes(1) ? [other] : [best, other], true);
      });
    });

    it('brings the whole series, those with the name right behind the best match', async () => {
      expect(await search(1)).toEqual(['Paperfox Story', 'Nightstory', 'Owl Story', 'Stories Off']);
      // Not a second time on the next page
      expect(await search(2)).toEqual(['Fox Story']);
      expect(find.mock.calls).toEqual([[1], [1]]);
    });

    it('finds the series through a match that is left out, and leaves it out itself', async () => {
      expect(await search(1, { withoutIds: [1] })).toEqual(['Owl Story', 'Nightstory', 'Stories Off']);
      expect(askedIds()).toEqual([[2, 5]]);
    });

    it('still shows what was found when the series cannot be loaded', async () => {
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      find.mockRejectedValueOnce(new Error('AniList does not answer'));
      expect(await search(1)).toEqual(['Paperfox Story', 'Owl Story']);
    });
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
