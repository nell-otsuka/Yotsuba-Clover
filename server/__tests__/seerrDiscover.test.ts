import { afterEach, describe, expect, it, vi } from 'vitest';
import { DISCOVER_PAGE_SIZE } from '../services/discoverPaginator.js';
import {
  DiscoverMediaDto,
  matchesSearchFilters,
  resolveReleaseStatus,
  SeerrClient,
  SeerrError,
  TMDB_GENRES,
} from '../services/seerrClient.js';
import { ServiceKeyLoader } from '../services/serviceKeyLoader.js';

function makeKeyLoader(): ServiceKeyLoader {
  return {
    getKeys: () => ({
      jellyfin: '',
      sonarr: '',
      radarr: '',
      prowlarr: '',
      bazarr: '',
      seerr: 'seerr-test-key',
    }),
  } as unknown as ServiceKeyLoader;
}

function makeRawResult(id: number, mediaType: 'movie' | 'tv', isAnime = false) {
  return {
    id,
    mediaType,
    title: mediaType === 'movie' ? `Movie ${id}` : undefined,
    name: mediaType === 'tv' ? `Series ${id}` : undefined,
    originalLanguage: isAnime ? 'ja' : 'en',
    genreIds: isAnime ? [16, 18] : [28],
    posterPath: `/poster-${id}.jpg`,
    backdropPath: `/bg-${id}.jpg`,
    voteAverage: 8.1,
    releaseDate: mediaType === 'movie' ? '2025-05-01' : undefined,
    firstAirDate: mediaType === 'tv' ? '2025-05-01' : undefined,
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('SeerrClient discover and search pagination', () => {
  it('packs anime TV and movie streams into exact 60-item pages with zero duplicates', async () => {
    const requestedUrls: string[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      requestedUrls.push(url);
      if (url.includes('/discover/tv')) {
        const page = Number(new URL(url).searchParams.get('page'));
        const start = (page - 1) * 20 + 1;
        return jsonResponse({
          page,
          totalPages: 4,
          results: Array.from({ length: 20 }, (_, i) => makeRawResult(start + i, 'tv', true)),
        });
      }
      if (url.includes('/discover/movies')) {
        const page = Number(new URL(url).searchParams.get('page'));
        if (page > 2) {
          return jsonResponse({ page, totalPages: 2, results: [] });
        }
        const start = (page - 1) * 20 + 1001;
        return jsonResponse({
          page,
          totalPages: 2,
          results: Array.from({ length: 20 }, (_, i) => makeRawResult(start + i, 'movie', true)),
        });
      }
      return jsonResponse({ results: [] }, 404);
    });

    const client = new SeerrClient('http://seerr.test', makeKeyLoader());
    const seen = new Set<string>();

    // 80 TV + 40 Movie = 120 unique titles -> exactly 2 full 60-item pages
    const p1 = await client.discover('anime', 1, { sort: 'rating' });
    expect(p1.page).toBe(1);
    expect(p1.items).toHaveLength(DISCOVER_PAGE_SIZE);
    expect(requestedUrls.some((u) => u.includes('genre=16&') && u.includes('language=ja'))).toBe(
      true
    );
    expect(requestedUrls.some((u) => u.includes('sortBy=vote_average.desc'))).toBe(true);

    for (const item of p1.items) {
      expect(seen.has(item.id)).toBe(false);
      seen.add(item.id);
    }

    const p2 = await client.discover('anime', 2, { sort: 'rating' });
    expect(p2.page).toBe(2);
    expect(p2.totalPages).toBe(2);
    expect(p2.items).toHaveLength(DISCOVER_PAGE_SIZE);
    for (const item of p2.items) {
      expect(seen.has(item.id)).toBe(false);
      seen.add(item.id);
    }
    expect(seen.size).toBe(120);
  });

  it('packs ragged search pages while filtering people and keeping posterless titles', async () => {
    // 5 upstream pages of 20 raw results, each containing actors and posterless items:
    // valid movie counts per upstream page: 17 total movies (14 with poster + 3 without poster) + 3 people
    // 5 * 17 = 85 movies -> 60 + 25
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const page = Number(new URL(String(input)).searchParams.get('page'));
      const baseId = page * 100;
      const results = [
        ...Array.from({ length: 14 }, (_, i) => makeRawResult(baseId + i, 'movie')),
        ...Array.from({ length: 3 }, (_, i) => ({
          id: baseId + 50 + i,
          mediaType: 'person' as const,
          name: `Actor ${i}`,
          posterPath: `/actor-${i}.jpg`,
        })),
        ...Array.from({ length: 3 }, (_, i) => ({
          ...makeRawResult(baseId + 80 + i, 'movie'),
          posterPath: null,
        })),
      ];
      return jsonResponse({ page, totalPages: 5, totalResults: 100, results });
    });

    const client = new SeerrClient('http://seerr.test', makeKeyLoader());

    const p1 = await client.search('rocky', 1);
    expect(p1.page).toBe(1);
    expect(p1.items).toHaveLength(DISCOVER_PAGE_SIZE);
    expect(p1.totalPages).toBe(2);

    const p2 = await client.search('rocky', 2);
    expect(p2.page).toBe(2);
    expect(p2.items).toHaveLength(25);
    expect(p2.totalPages).toBe(2);

    const all = [...p1.items, ...p2.items];
    expect(new Set(all.map((i) => i.id)).size).toBe(85);
    expect(all.filter((i) => i.poster === '')).toHaveLength(15);
  });

  it('packs 20-item movie pages to 60 items, caps totalPages, and forwards genre and newest sort', async () => {
    const requestedUrls: string[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      requestedUrls.push(url);
      const page = Number(new URL(url).searchParams.get('page'));
      const start = (page - 1) * 20 + 1;
      return jsonResponse({
        page,
        totalPages: 1001,
        totalResults: 20001,
        results: Array.from({ length: 20 }, (_, i) => makeRawResult(start + i, 'movie')),
      });
    });

    const client = new SeerrClient('http://seerr.test', makeKeyLoader());
    const res = await client.discover('movies', 1, { genre: 'Action', sort: 'newest' });
    expect(res.items).toHaveLength(DISCOVER_PAGE_SIZE);
    expect(res.totalPages).toBeLessThanOrEqual(500);
    expect(res.totalPages).toBeGreaterThan(100);
    expect(requestedUrls[0]).toContain('genre=28');
    expect(requestedUrls[0]).toContain('sortBy=primary_release_date.desc');
    expect(requestedUrls[0]).toContain('primaryReleaseDateLte=');

    // Jumping directly to a distant page fills 60 items without fetching every page in between
    const beforeJump = requestedUrls.length;
    const far = await client.discover('movies', 40, { genre: 'Action', sort: 'newest' });
    expect(far.page).toBe(40);
    expect(far.items).toHaveLength(DISCOVER_PAGE_SIZE);
    expect(requestedUrls.length - beforeJump).toBeLessThanOrEqual(6);
  });

  it('propagates errors instead of returning empty results when Seerr is unreachable', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('ECONNREFUSED'));
    const client = new SeerrClient('http://seerr.test', makeKeyLoader());
    await expect(client.discover('anime', 1)).rejects.toThrow('Seerr does not answer');
    await expect(client.discover('movies', 1)).rejects.toThrow('Seerr does not answer');
  });

  it('forwards status filters cleanly for upcoming, releasing, and finished', async () => {
    const requestedUrls: string[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      requestedUrls.push(url);
      return jsonResponse({
        page: 1,
        totalPages: 1,
        totalResults: 1,
        results: [
          {
            ...makeRawResult(99, url.includes('/tv') ? 'tv' : 'movie', true),
            releaseDate: '2027-12-15',
            firstAirDate: '2027-12-15',
          },
        ],
      });
    });

    const client = new SeerrClient('http://seerr.test', makeKeyLoader());

    const upcoming = await client.discover('movies', 1, { sort: 'newest', status: 'upcoming' });
    expect(requestedUrls[0]).toContain('sortBy=primary_release_date.asc');
    expect(requestedUrls[0]).toContain('primaryReleaseDateGte=');
    expect(upcoming.items[0].releaseDate).toBe('2027-12-15');
    expect(upcoming.items[0].releaseStatus).toBe('Upcoming');

    requestedUrls.length = 0;
    await client.discover('anime', 1, { sort: 'newest', status: 'releasing' });
    expect(requestedUrls).toHaveLength(1);
    expect(requestedUrls[0]).toContain('/discover/tv');
    expect(requestedUrls[0]).toContain('status=0');

    requestedUrls.length = 0;
    await client.discover('tv', 1, { sort: 'popular', status: 'finished' });
    expect(requestedUrls[0]).toContain('sortBy=popularity.desc');
    expect(requestedUrls[0]).toContain('status=3%7C4');
    expect(requestedUrls[0]).toContain('firstAirDateLte=');

    requestedUrls.length = 0;
    await client.discover('movies', 1, { sort: 'newest', dir: 'asc', status: 'all' });
    expect(requestedUrls[0]).toContain('sortBy=primary_release_date.asc');
    expect(requestedUrls[0]).toContain('primaryReleaseDateGte=1900-01-01');
  });

  it('asks for one season, also together with a status', async () => {
    const requested: URL[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      requested.push(new URL(String(input)));
      return jsonResponse({ page: 1, totalPages: 1, totalResults: 0, results: [] });
    });
    const client = new SeerrClient('http://seerr.test', makeKeyLoader());
    const rangeOf = async (tab: 'movies' | 'tv', options: object) => {
      requested.length = 0;
      await client.discover(tab, 1, options);
      const { searchParams } = requested[0];
      const key = tab === 'movies' ? 'primaryReleaseDate' : 'firstAirDate';
      return [searchParams.get(`${key}Gte`), searchParams.get(`${key}Lte`)];
    };

    expect(await rangeOf('tv', { season: '2024-winter' })).toEqual(['2023-12-22', '2024-03-21']);
    expect(await rangeOf('tv', { season: '2025-fall' })).toEqual(['2025-09-21', '2025-12-21']);
    // What is still to come belongs to its season too
    expect(await rangeOf('movies', { season: '2099' })).toEqual(['2099-01-01', '2099-12-31']);
    expect(await rangeOf('tv', { season: '2024-spring', status: 'finished' })).toEqual([
      '2024-03-22',
      '2024-06-20',
    ]);
    const [from, to] = await rangeOf('tv', { season: '2099-spring', status: 'finished' });
    expect(from).toBe('2099-03-22');
    expect(to! < from!).toBe(true);
    expect(await rangeOf('tv', { season: 'nonsense', sort: 'popular' })).toEqual([null, null]);
  });

  it('excludes library items before packing pages so non-final pages stay full and totalPages is accurate', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const page = Number(new URL(String(input)).searchParams.get('page'));
      const start = (page - 1) * 20 + 1;
      return jsonResponse({
        page,
        totalPages: 4,
        totalResults: 80,
        results: Array.from({ length: 20 }, (_, i) => makeRawResult(start + i, 'movie')),
      });
    });

    const client = new SeerrClient('http://seerr.test', makeKeyLoader());
    // Exclude 10 items spread across pages 1-4 -> 70 remain -> page 1 = 60, page 2 = 10, totalPages = 2
    const excludedIds = new Set([1, 2, 3, 21, 22, 41, 42, 61, 62, 63]);
    const p1 = await client.discover('movies', 1, {
      exclude: (item) => excludedIds.has(item.tmdbId),
    });
    expect(p1.items).toHaveLength(DISCOVER_PAGE_SIZE);
    expect(p1.items.some((item) => excludedIds.has(item.tmdbId))).toBe(false);

    const p2 = await client.discover('movies', 2, {
      exclude: (item) => excludedIds.has(item.tmdbId),
    });
    expect(p2.items).toHaveLength(10);
    expect(p2.totalPages).toBe(2);
  });

  it('returns empty overview, genres, and studio instead of fake placeholders when absent', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () =>
      jsonResponse({
        page: 1,
        totalPages: 1,
        totalResults: 1,
        results: [
          {
            id: 777,
            mediaType: 'movie',
            title: 'Bare Movie',
            originalLanguage: 'en',
            genreIds: [],
            posterPath: '/poster-777.jpg',
            backdropPath: '/bg-777.jpg',
            voteAverage: 7.0,
            releaseDate: '2025-02-01',
          },
        ],
      })
    );

    const client = new SeerrClient('http://seerr.test', makeKeyLoader());
    const res = await client.discover('movies', 1);

    expect(res.items).toHaveLength(1);
    expect(res.items[0].overview).toBe('');
    expect(res.items[0].genres).toEqual([]);
    expect(res.items[0].studio).toBe('');
  });
});

describe('matchesSearchFilters', () => {
  const show: DiscoverMediaDto = {
    id: 'tmdb-tv-1',
    tmdbId: 1,
    category: 'tv',
    title: 'Sample Show',
    year: '2025',
    rating: 7.5,
    ratingVotes: 100,
    poster: '',
    backdrop: '',
    overview: '',
    genres: ['Drama'],
    runtimeMin: 45,
    studio: '',
    libraryStatus: 'discover',
    inWatchlist: false,
    cast: [],
    releaseDate: '2025-05-01',
    format: 'tv',
    releaseStatus: 'Releasing',
  };
  const today = '2025-06-01';
  const matches = (filters: object, item = show) => matchesSearchFilters(item, filters, today);

  it('filters by genre, season and status together', () => {
    expect(matches({})).toBe(true);
    expect(matches({ genre: 'Drama', season: '2025-spring', status: 'releasing' })).toBe(true);
    expect(matches({ genre: 'Comedy' })).toBe(false);
    expect(matches({ season: '2025-winter' })).toBe(false);
    expect(matches({ status: 'finished' })).toBe(false);
  });

  it('tells what is not out yet from what is', () => {
    const coming = { ...show, releaseDate: '2025-07-01', releaseStatus: 'Upcoming' } as typeof show;
    expect(matches({ status: 'upcoming' }, coming)).toBe(true);
    expect(matches({ status: 'releasing' }, coming)).toBe(false);
    expect(matches({ status: 'upcoming' })).toBe(false);
    expect(matches({ status: 'upcoming' }, { ...coming, releaseDate: '' })).toBe(true);
  });
});

describe('resolveReleaseStatus', () => {
  it('marks future and pre-release titles as Upcoming instead of Released or Airing', () => {
    expect(resolveReleaseStatus('Post Production', '2027-12-15', 'movie', '2026-12-15')).toBe(
      'Upcoming'
    );
    expect(resolveReleaseStatus(undefined, '2027-12-15', 'movie', '2026-12-15')).toBe('Upcoming');
    expect(resolveReleaseStatus('Released', '2027-12-15', 'movie', '2026-12-15')).toBe('Upcoming');
    expect(resolveReleaseStatus('In Production', '', 'movie', '2026-12-15')).toBe('Upcoming');
    expect(resolveReleaseStatus('Planned', '', 'tv', '2026-12-15')).toBe('Upcoming');
  });

  it('normalizes active, ended, released, and canceled statuses', () => {
    expect(resolveReleaseStatus('Returning Series', '2025-10-01', 'tv', '2026-12-15')).toBe(
      'Releasing'
    );
    expect(resolveReleaseStatus('Continuing', '2025-10-01', 'tv', '2026-12-15')).toBe('Releasing');
    expect(resolveReleaseStatus('Ended', '2024-04-01', 'tv', '2026-12-15')).toBe('Finished');
    expect(resolveReleaseStatus('Released', '2025-05-01', 'movie', '2026-12-15')).toBe('Released');
    expect(resolveReleaseStatus('Canceled', '2024-01-01', 'tv', '2026-12-15')).toBe('Canceled');
    expect(resolveReleaseStatus(undefined, '2025-05-01', 'movie', '2026-12-15')).toBe('Released');
    expect(resolveReleaseStatus(undefined, '2025-05-01', 'tv', '2026-12-15')).toBe('');
  });

  it('handles non-string rawStatus and releaseDate without throwing', () => {
    const asText = (value: unknown) => value as string;
    expect(resolveReleaseStatus(asText(123), asText(20271215), 'movie', '2026-12-15')).toBe(
      'Released'
    );
    expect(resolveReleaseStatus(asText({ bad: true }), asText(['2027']), 'tv', '2026-12-15')).toBe(
      ''
    );
    expect(resolveReleaseStatus(asText(null), '2027-12-15', 'tv', '2026-12-15')).toBe('Upcoming');
  });
});

describe('Seerr canonical genre map and detail cache', () => {
  it('resolves Documentary, War, Western, Kids, and War & Politics', () => {
    expect(TMDB_GENRES[99]).toBe('Documentary');
    expect(TMDB_GENRES[10752]).toBe('War');
    expect(TMDB_GENRES[37]).toBe('Western');
    expect(TMDB_GENRES[10762]).toBe('Kids');
    expect(TMDB_GENRES[10768]).toBe('War & Politics');

  });

  it('does not cache partial TV season failures in detailCache', async () => {
    let seasonCalls = 0;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith('/api/v1/tv/42')) {
        return jsonResponse({
          name: 'Show 42',
          numberOfSeasons: 2,
          seasons: [{ seasonNumber: 1 }, { seasonNumber: 2 }],
        });
      }
      if (url.endsWith('/season/1')) {
        seasonCalls += 1;
        return jsonResponse({ episodes: [{ episodeNumber: 1, seasonNumber: 1, name: 'Ep 1' }] });
      }
      if (url.endsWith('/season/2')) {
        return seasonCalls === 1
          ? jsonResponse({ error: 'boom' }, 500)
          : jsonResponse({ episodes: [{ episodeNumber: 1, seasonNumber: 2, name: 'S2 Ep 1' }] });
      }
      return jsonResponse({}, 404);
    });

    const client = new SeerrClient('http://seerr.test', makeKeyLoader());
    const first = await client.getMediaDetail('tv', 42);
    expect(first?.episodes).toHaveLength(1);

    const second = await client.getMediaDetail('tv', 42);
    expect(second?.episodes).toHaveLength(2);
    expect(seasonCalls).toBe(2);
  });

  it('passes timeout signals and checks delete status in deleteMediaRecordByTmdb', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const signals: (AbortSignal | null | undefined)[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      signals.push(init?.signal);
      if (String(input).includes('/api/v1/movie/7')) {
        return jsonResponse({ mediaInfo: { id: 77 } });
      }
      return new Response('err', { status: 500 });
    });

    const client = new SeerrClient('http://seerr.test', makeKeyLoader());
    await client.deleteMediaRecordByTmdb(7, 'movie');

    expect(signals).toHaveLength(2);
    expect(signals.every(Boolean)).toBe(true);
    expect(warnSpy).toHaveBeenCalledOnce();
  });

  it('throws on partial anime stream failures instead of truncating pagination', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('/discover/tv')) {
        return jsonResponse({
          page: 1,
          totalPages: 5,
          results: [makeRawResult(1, 'tv', true)],
        });
      }
      return new Response('Movie stream down', { status: 500 });
    });

    const client = new SeerrClient('http://seerr.test', makeKeyLoader());
    await expect(client.discover('anime', 1)).rejects.toThrow('Seerr has a problem (500)');

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('/discover/movies')) {
        return jsonResponse({
          page: 1,
          totalPages: 3,
          results: [makeRawResult(2, 'movie', true)],
        });
      }
      return new Response('TV stream down', { status: 503 });
    });

    await expect(client.discover('anime', 1)).rejects.toThrow('Seerr has a problem (503)');
  });

  it('preserves sNum fallback for episodes missing seasonNumber and only returns null on 404', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith('/api/v1/tv/77')) {
        return jsonResponse({
          name: 'Multi Season Show',
          numberOfSeasons: 3,
          seasons: [{ seasonNumber: 2 }, { seasonNumber: 3 }],
        });
      }
      if (url.endsWith('/season/2')) {
        return jsonResponse({ episodes: [{ episodeNumber: 1, name: 'S2E1' }] });
      }
      if (url.endsWith('/season/3')) {
        return jsonResponse({ episodes: [{ episodeNumber: 1, name: 'S3E1' }] });
      }
      if (url.endsWith('/api/v1/tv/404')) return new Response('Not found', { status: 404 });
      if (url.endsWith('/api/v1/tv/401')) return new Response('Unauthorized', { status: 401 });
      if (url.endsWith('/api/v1/tv/403')) return new Response('Forbidden', { status: 403 });
      if (url.endsWith('/api/v1/tv/500')) return new Response('Server error', { status: 500 });
      return jsonResponse({}, 404);
    });

    const client = new SeerrClient('http://seerr.test', makeKeyLoader());
    const detail = await client.getMediaDetail('tv', 77);
    expect(detail?.episodes.map((e) => e.season)).toEqual([2, 3]);

    expect(await client.getMediaDetail('tv', 404)).toBeNull();
    await expect(client.getMediaDetail('tv', 401)).rejects.toBeInstanceOf(SeerrError);
    await expect(client.getMediaDetail('tv', 403)).rejects.toBeInstanceOf(SeerrError);
    await expect(client.getMediaDetail('tv', 500)).rejects.toBeInstanceOf(SeerrError);
  });

  it('awaits keyLoader.ensureKeys() when cached seerr key is empty', async () => {
    const keyLoader = {
      getKeys: vi.fn(() => ({ seerr: '' })),
      ensureKeys: vi.fn(async () => ({ seerr: 'resolved-seerr-key' })),
    } as unknown as ServiceKeyLoader;
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(jsonResponse({ tv: 'tvdb', anime: 'tvdb' }));

    const client = new SeerrClient('http://seerr.test', keyLoader);
    expect(await client.hasSonarrSeasons()).toBe(true);
    expect(keyLoader.ensureKeys).toHaveBeenCalledTimes(1);
    expect(fetchSpy.mock.calls[0]?.[1]?.headers).toMatchObject({
      'X-Api-Key': 'resolved-seerr-key',
    });
  });
});
