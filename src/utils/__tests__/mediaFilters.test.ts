import { describe, expect, it } from 'vitest';
import {
  extractTopGenres,
  filterAndSortLibrary,
  filterDiscoverInLibrary,
  NO_FILTERS,
  filterDiscoverItems,
  getComingSoon,
  getContinueWatching,
  getHeroSlides,
  getLibraryItems,
  isUnreleasedTitle,
  withLibraryTitles,
} from '../mediaFilters';
import { ScheduleEvent } from '../../types';
import { createDownload, createItem } from './fixtures';

const installed = createItem({ tmdbId: 1, title: 'B', rating: 7 });
const saved = createItem({ tmdbId: 2, title: 'A', rating: 9, libraryStatus: 'saved', genres: ['Drama'] });
const unknown = createItem({ tmdbId: 3, title: 'C', libraryStatus: 'discover' });
const downloading = createItem({ ...unknown, tmdbId: 4, downloads: [createDownload({ tmdbId: 4 })] });
const all = [saved, installed, unknown, downloading];

describe('media filtering utilities', () => {
  it('keeps only titles that are in the library or actively downloading', () => {
    const emptyDownloads = createItem({ ...unknown, tmdbId: 5, downloads: [] });
    expect(getLibraryItems([...all, emptyDownloads])).toEqual([saved, installed, downloading]);
  });

  it('filters Discover titles by library status', () => {
    expect(filterDiscoverItems(all, 'all')).toEqual(all);
    expect(filterDiscoverItems(all, 'not-in-library')).toEqual([unknown, downloading]);
    expect(filterDiscoverItems(all, 'in-library')).toEqual([saved, installed]);
  });

  it('filters and sorts Discover In library mode across tab, genre, status, and search query', () => {
    const upcomingMovie = createItem({
      tmdbId: 31,
      category: 'movies',
      format: 'movie',
      title: 'The Hunt for Gollum',
      year: '2027',
      releaseDate: '2027-12-15',
      releaseStatus: 'Upcoming',
      genres: ['Fantasy', 'Adventure'],
      rating: 0,
      libraryStatus: 'saved',
    });
    const releasedAnime = createItem({
      tmdbId: 32,
      category: 'anime',
      format: 'anime-series',
      title: 'Apothecary Diaries',
      year: '2023',
      releaseDate: '2023-10-22',
      releaseStatus: 'Releasing',
      genres: ['Drama', 'Mystery'],
      rating: 8.7,
      libraryStatus: 'ready',
    });
    const library = [upcomingMovie, releasedAnime, unknown];

    expect(
      filterDiscoverInLibrary(
        library,
        { tab: 'anime', genre: 'All', season: 'all', release: 'all', list: 'all', sort: 'rating', dir: 'desc', query: '' },
        '2026-12-15'
      )
    ).toEqual([releasedAnime]);

    expect(
      filterDiscoverInLibrary(
        library,
        { tab: 'movies', genre: 'Fantasy', season: 'all', release: 'upcoming', list: 'all', sort: 'newest', dir: 'asc', query: '' },
        '2026-12-15'
      )
    ).toEqual([upcomingMovie]);

    expect(
      filterDiscoverInLibrary(
        library,
        { tab: 'movies', genre: 'All', season: 'all', release: 'all', list: 'all', sort: 'newest', dir: 'desc', query: 'gollum' },
        '2026-12-15'
      )
    ).toEqual([upcomingMovie]);
    // A search stays in the open tab
    expect(
      filterDiscoverInLibrary(library, { ...NO_FILTERS, tab: 'anime', sort: 'newest', dir: 'desc', query: 'gollum' })
    ).toEqual([]);

    const sciFiMovie = createItem({
      tmdbId: 33,
      category: 'movies',
      format: 'movie',
      title: 'Recent Sci-Fi',
      year: '2026',
      releaseDate: '2026-11-20',
      releaseStatus: 'Released',
      genres: ['Science Fiction'],
      rating: 7.9,
      libraryStatus: 'ready',
    });
    const canceledShow = createItem({
      tmdbId: 34,
      category: 'tv',
      format: 'tv',
      title: 'Canceled Show',
      year: '2024',
      releaseDate: '2024-01-10',
      releaseStatus: 'Canceled',
      genres: ['Drama'],
      rating: 7.2,
      libraryStatus: 'ready',
    });
    const oldMovie = createItem({
      tmdbId: 35,
      category: 'movies',
      format: 'movie',
      title: 'Old Sci-Fi',
      year: '2015',
      releaseDate: '2015-05-01',
      releaseStatus: 'Released',
      genres: ['Science Fiction'],
      rating: 8.1,
      libraryStatus: 'ready',
    });
    expect(
      filterDiscoverInLibrary(
        [sciFiMovie, oldMovie, upcomingMovie],
        { tab: 'movies', genre: 'Sci-Fi', season: 'all', release: 'releasing', list: 'all', sort: 'newest', dir: 'desc', query: '' },
        '2026-12-15'
      )
    ).toEqual([sciFiMovie]);
    expect(
      filterDiscoverInLibrary(
        [canceledShow, releasedAnime],
        { tab: 'tv', genre: 'All', season: 'all', release: 'finished', list: 'all', sort: 'newest', dir: 'desc', query: '' },
        '2026-12-15'
      )
    ).toEqual([canceledShow]);

    expect(
      filterDiscoverInLibrary(
        [upcomingMovie, releasedAnime, sciFiMovie],
        { tab: 'anime', genre: 'Drama', season: 'all', release: 'releasing', list: 'all', sort: 'newest', dir: 'desc', query: '' },
        '2026-12-15'
      )
    ).toEqual([releasedAnime]);
  });

  it('gives a card of AniList the state of its title, but not its name', () => {
    const own = createItem({ id: 'jf', tmdbId: 9, title: 'Paper Fox', libraryStatus: 'ready' });
    const card = (id: number, isShared: boolean, titleKey?: string) =>
      createItem({
        id: `anilist-${id}`,
        tmdbId: 0,
        title: `Paper Fox ${id}`,
        poster: `cover-${id}`,
        libraryStatus: 'discover',
        anilist: { id, isShared, titleKey },
      });
    const [single, shared, movie, unlinked] = withLibraryTitles(
      [card(1, false, 'tv:9'), card(2, true, 'tv:9'), card(3, false, 'movie:9'), card(4, false)],
      [own]
    );
    expect(single).toMatchObject({
      id: 'anilist-1', title: 'Paper Fox 1', poster: 'cover-1', tmdbId: 9, libraryStatus: 'ready',
    });
    // Nobody knows which season is installed, only that the series is in the library
    expect(shared).toMatchObject({ title: 'Paper Fox 2', libraryStatus: 'saved', inWatchlist: true });
    expect(movie.libraryStatus).toBe('discover');
    expect(unlinked.libraryStatus).toBe('discover');
  });

  it('filters by Installed and Not Installed', () => {
    expect(filterAndSortLibrary(all, 'ready', NO_FILTERS, 'rating')).toEqual([installed]);
    // Everything is in one of the two, also what only downloads so far
    const others = filterAndSortLibrary(all, 'saved', NO_FILTERS, 'title');
    expect(others).toContain(saved);
    expect(others).toHaveLength(all.length - 1);
  });

  it('combines genre, season and status', () => {
    const base = { genres: ['Drama'], releaseStatus: 'Finished' };
    const spring = createItem({ ...base, title: 'A', releaseDate: '2026-03-28' });
    const sequel = createItem({
      ...base,
      title: 'B',
      releaseDate: '2024-01-05',
      startDates: ['2024-01-05', '2026-06-10'],
      releaseStatus: 'Releasing',
    });
    const summer = createItem({ ...base, title: 'C', releaseDate: '2026-06-28' });
    const list = (filters: Partial<typeof NO_FILTERS>) =>
      filterAndSortLibrary(
        [spring, sequel, summer],
        'all',
        { ...NO_FILTERS, ...filters },
        'title'
      ).map((item) => item.title);
    expect(list({ season: '2026-spring' })).toEqual(['A', 'B']);
    expect(list({ season: '2026' })).toEqual(['A', 'B', 'C']);
    expect(list({ season: '2024-winter' })).toEqual(['B']);
    expect(list({ season: '2026-spring', release: 'finished' })).toEqual(['A']);
    expect(list({ season: '2026-spring', genre: 'Comedy' })).toEqual([]);
  });

  it('finds a title by every status its seasons have on AniList', () => {
    const base = { category: 'anime', libraryStatus: 'ready' } as const;
    const both = createItem({ ...base, title: 'A', listStatuses: ['COMPLETED', 'PLANNING'] });
    const seen = createItem({ ...base, title: 'B', listStatuses: ['COMPLETED'] });
    const unlisted = createItem({ ...base, title: 'C' });
    const list = (status: typeof NO_FILTERS.list) =>
      filterAndSortLibrary(
        [both, seen, unlisted],
        'all',
        { ...NO_FILTERS, list: status },
        'title'
      ).map((item) => item.title);
    expect(list('PLANNING')).toEqual(['A']);
    expect(list('COMPLETED')).toEqual(['A', 'B']);
    expect(list('DROPPED')).toEqual([]);
    expect(list('all')).toEqual(['A', 'B', 'C']);
  });

  it('sorts by Date Added, Rating, Release Date, and Title in both ASC and DESC', () => {
    const older = createItem({
      tmdbId: 21,
      title: 'Beta',
      rating: 6.5,
      year: '2020',
      releaseDate: '2020-03-10',
      addedAt: '2026-12-01T00:00:00Z',
    });
    const newer = createItem({
      tmdbId: 22,
      title: 'Alpha',
      rating: 9.1,
      year: '2026',
      releaseDate: '2026-11-20',
      addedAt: '2026-12-10T00:00:00Z',
    });
    const mid = createItem({
      tmdbId: 23,
      title: 'Gamma',
      rating: 8.0,
      year: '2026',
      releaseDate: '2026-02-05',
      addedAt: '2026-12-05T00:00:00Z',
    });
    const sample = [older, newer, mid];

    expect(filterAndSortLibrary(sample, 'all', NO_FILTERS, 'added', 'desc')).toEqual([
      newer,
      mid,
      older,
    ]);
    expect(filterAndSortLibrary(sample, 'all', NO_FILTERS, 'added', 'asc')).toEqual([
      older,
      mid,
      newer,
    ]);
    expect(filterAndSortLibrary(sample, 'all', NO_FILTERS, 'rating', 'desc')).toEqual([
      newer,
      mid,
      older,
    ]);
    expect(filterAndSortLibrary(sample, 'all', NO_FILTERS, 'rating', 'asc')).toEqual([
      older,
      mid,
      newer,
    ]);
    expect(filterAndSortLibrary(sample, 'all', NO_FILTERS, 'year', 'desc')).toEqual([
      newer,
      mid,
      older,
    ]);
    expect(filterAndSortLibrary(sample, 'all', NO_FILTERS, 'year', 'asc')).toEqual([
      older,
      mid,
      newer,
    ]);
    expect(filterAndSortLibrary(sample, 'all', NO_FILTERS, 'title', 'asc')).toEqual([
      newer,
      older,
      mid,
    ]);
    expect(filterAndSortLibrary(sample, 'all', NO_FILTERS, 'title', 'desc')).toEqual([
      mid,
      older,
      newer,
    ]);
  });

  it('sorts by File Size in ASC and DESC while always placing 0 MB items at the bottom', () => {
    const small = createItem({ tmdbId: 41, title: 'Small', sizeGB: 2.5 });
    const large = createItem({ tmdbId: 42, title: 'Large', sizeGB: 24.0 });
    const medium = createItem({ tmdbId: 43, title: 'Medium', sizeGB: 8.2 });
    const zeroA = createItem({ tmdbId: 44, title: 'Alpha Empty', sizeGB: 0, libraryStatus: 'saved' });
    const zeroB = createItem({ tmdbId: 45, title: 'Beta Empty', sizeGB: undefined, libraryStatus: 'saved' });
    const sample = [zeroB, small, zeroA, large, medium];

    expect(filterAndSortLibrary(sample, 'all', NO_FILTERS, 'size', 'desc')).toEqual([
      large,
      medium,
      small,
      zeroA,
      zeroB,
    ]);
    expect(filterAndSortLibrary(sample, 'all', NO_FILTERS, 'size', 'asc')).toEqual([
      small,
      medium,
      large,
      zeroA,
      zeroB,
    ]);
  });

  it('pins items without release or added dates to the bottom in ascending and descending sorts', () => {
    const older = createItem({
      tmdbId: 51,
      title: 'Older',
      year: '2020',
      releaseDate: '2020-01-01',
      addedAt: '2026-01-01T00:00:00Z',
    });
    const newer = createItem({
      tmdbId: 52,
      title: 'Newer',
      year: '2025',
      releaseDate: '2025-01-01',
      addedAt: '2026-06-01T00:00:00Z',
    });
    const undated = createItem({
      tmdbId: 53,
      title: 'Undated',
      year: '',
      releaseDate: '',
      addedAt: '',
    });
    const sample = [undated, newer, older];

    expect(filterAndSortLibrary(sample, 'all', NO_FILTERS, 'year', 'asc')).toEqual([
      older,
      newer,
      undated,
    ]);
    expect(filterAndSortLibrary(sample, 'all', NO_FILTERS, 'year', 'desc')).toEqual([
      newer,
      older,
      undated,
    ]);
    expect(filterAndSortLibrary(sample, 'all', NO_FILTERS, 'added', 'asc')).toEqual([
      older,
      newer,
      undated,
    ]);
    expect(filterAndSortLibrary(sample, 'all', NO_FILTERS, 'added', 'desc')).toEqual([
      newer,
      older,
      undated,
    ]);
  });

  it('lists genres starting with All', () => {
    expect(extractTopGenres(all)).toEqual(['All', 'Drama', 'Fantasy']);
  });

  it('leaves out tags of a single title when there are many', () => {
    const tags = Array.from({ length: 40 }, (_, i) => `Tag ${i}`);
    const tagged = createItem({ tmdbId: 6, genres: [...tags, 'Drama'] });
    expect(extractTopGenres([...all, tagged])).toEqual(['All', 'Drama', 'Fantasy']);
  });

  it('leaves titles without a picture out of the banner', () => {
    expect(getHeroSlides([installed, createItem({ tmdbId: 5, backdrop: '' })])).toEqual([installed]);
  });

  it('starts the banner with what can be watched, and fills it up to six', () => {
    const seen = createItem({ tmdbId: 40, rating: 9.5, watched: true });
    const stuck = createItem({ tmdbId: 41, rating: 9.4, nextMissing: { season: 1, episode: 7 } });
    const others = [1, 2, 3, 4].map((n) =>
      createItem({ tmdbId: 50 + n, rating: 9 - n, libraryStatus: 'discover' })
    );
    const slides = getHeroSlides([...others, seen, stuck, installed]);
    expect(slides).toEqual([installed, seen, stuck, ...others.slice(0, 3)]);
  });

  it('keeps Continue Watching strictly within the current collection', () => {
    const watching = createItem({ tmdbId: 10, category: 'anime', resumeMinutes: 14 });
    expect(getContinueWatching([installed, watching, saved])).toEqual([watching]);
    expect(getContinueWatching([installed, saved])).toEqual([]);
    expect(getContinueWatching([{ ...watching, shelved: true }])).toEqual([]);
  });

  it('lists Continue Watching by last played, newest first', () => {
    const older = createItem({ tmdbId: 11, resumeMinutes: 3, lastPlayedAt: '2026-12-01T00:00:00Z' });
    const newer = createItem({ tmdbId: 12, resumeMinutes: 3, lastPlayedAt: '2026-12-05T00:00:00Z' });
    const unknown = createItem({ tmdbId: 13, resumeMinutes: 3 });
    expect(getContinueWatching([unknown, older, newer])).toEqual([newer, older, unknown]);
  });

  it('shows what comes out soon', () => {
    const events: ScheduleEvent[] = [
      {
        id: 'e1',
        mediaId: 'm1',
        title: 'Anime Ep',
        category: 'anime',
        subtitle: 'S1 E2',
        airDate: '2026-12-20T00:00:00Z',
        poster: '',
        monitored: true,
        source: 'sonarr',
      },
      {
        id: 'e2',
        mediaId: 'm2',
        title: 'Movie Release',
        category: 'movies',
        subtitle: 'Cinema',
        airDate: '2026-12-22T00:00:00Z',
        poster: '',
        monitored: true,
        source: 'radarr',
      },
    ];
    expect(getComingSoon(events).map((e) => e.id)).toEqual(['e1', 'e2']);
  });

  it('identifies unreleased titles and unlocks cached Upcoming items on release day', () => {
    expect(isUnreleasedTitle(createItem({ releaseStatus: 'Upcoming', libraryStatus: 'discover' }), '2026-12-20')).toBe(true);
    expect(isUnreleasedTitle(createItem({ releaseStatus: 'Upcoming', libraryStatus: 'saved' }), '2026-12-20')).toBe(true);
    expect(isUnreleasedTitle(createItem({ releaseStatus: 'upcoming', libraryStatus: 'discover' }), '2026-12-20')).toBe(true);
    expect(isUnreleasedTitle(createItem({ releaseStatus: 'Upcoming', libraryStatus: 'ready', releaseDate: '2027-06-01' }), '2026-12-20')).toBe(false);
    expect(isUnreleasedTitle(createItem({ releaseStatus: 'Upcoming', libraryStatus: 'discover', releaseDate: '2026-12-21' }), '2026-12-20')).toBe(true);
    expect(isUnreleasedTitle(createItem({ releaseStatus: 'Upcoming', libraryStatus: 'discover', releaseDate: '2026-12-20' }), '2026-12-20')).toBe(false);
    expect(isUnreleasedTitle(createItem({ releaseStatus: 'Upcoming', libraryStatus: 'saved', releaseDate: '2026-12-19' }), '2026-12-20')).toBe(false);
    expect(isUnreleasedTitle(createItem({ releaseStatus: 'Planned', libraryStatus: 'discover' }), '2026-12-20')).toBe(true);
    expect(isUnreleasedTitle(createItem({ releaseStatus: 'In Production', libraryStatus: 'saved' }), '2026-12-20')).toBe(true);
    expect(isUnreleasedTitle(createItem({ releaseStatus: 'Rumored', libraryStatus: 'discover' }), '2026-12-20')).toBe(true);
    expect(isUnreleasedTitle(createItem({ releaseStatus: 'Unreleased', libraryStatus: 'discover' }), '2026-12-20')).toBe(true);
    expect(isUnreleasedTitle(createItem({ releaseStatus: 'In Production', libraryStatus: 'discover', releaseDate: '2026-01-01' }), '2026-12-20')).toBe(true);
    expect(isUnreleasedTitle(createItem({ releaseStatus: 'Released', libraryStatus: 'discover', releaseDate: '2027-01-01' }), '2026-12-20')).toBe(true);
    expect(isUnreleasedTitle(createItem({ releaseStatus: 'Releasing', libraryStatus: 'discover' }), '2026-12-20')).toBe(false);
    expect(isUnreleasedTitle(createItem({ releaseStatus: 'Released', libraryStatus: 'saved' }), '2026-12-20')).toBe(false);
    expect(isUnreleasedTitle(createItem({ releaseStatus: 'Finished', libraryStatus: 'saved' }), '2026-12-20')).toBe(false);
  });
});
