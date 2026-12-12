import { afterEach, describe, expect, it, vi } from 'vitest';
import { SeerrClient } from '../services/seerrClient.js';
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
  it('combines all anime TV and movie items without dropping or duplicating titles across pages', async () => {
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

    const p1 = await client.discover('anime', 1, { genre: 'Drama', sort: 'rating' });
    expect(p1.totalPages).toBe(4);
    expect(p1.items).toHaveLength(40);
    expect(p1.genres).toContain('Drama');
    expect(p1.genres).not.toContain('Animation');
    // Multi-genre query parameter must be URL-encoded for Seerr (16%2C18)
    expect(requestedUrls.some((u) => u.includes('genre=16%2C18') && u.includes('language=ja'))).toBe(
      true
    );
    expect(requestedUrls.some((u) => u.includes('sortBy=vote_average.desc'))).toBe(true);

    for (const item of p1.items) {
      expect(seen.has(item.id)).toBe(false);
      seen.add(item.id);
    }

    const p2 = await client.discover('anime', 2, { genre: 'Drama', sort: 'rating' });
    expect(p2.items).toHaveLength(40);
    for (const item of p2.items) {
      expect(seen.has(item.id)).toBe(false);
      seen.add(item.id);
    }

    // Page 3 continues TV stream cleanly after movies finish on page 2
    const p3 = await client.discover('anime', 3, { genre: 'Drama', sort: 'rating' });
    expect(p3.totalPages).toBe(4);
    expect(p3.items).toHaveLength(20);
    for (const item of p3.items) {
      expect(seen.has(item.id)).toBe(false);
      seen.add(item.id);
    }
  });

  it('caps totalPages at TMDB 500-page limit and forwards server-side genre and newest sort', async () => {
    const requestedUrls: string[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      requestedUrls.push(String(input));
      return jsonResponse({
        page: 1,
        totalPages: 1001,
        totalResults: 20001,
        results: [makeRawResult(42, 'movie')],
      });
    });

    const client = new SeerrClient('http://seerr.test', makeKeyLoader());
    const res = await client.discover('movies', 1, { genre: 'Action', sort: 'newest' });
    expect(res.totalPages).toBe(500);
    expect(res.items).toHaveLength(1);
    expect(requestedUrls[0]).toContain('genre=28');
    expect(requestedUrls[0]).toContain('sortBy=primary_release_date.desc');
    expect(requestedUrls[0]).toContain('primaryReleaseDateLte=');
  });

  it('propagates errors instead of returning empty results when Seerr is unreachable', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('ECONNREFUSED'));
    const client = new SeerrClient('http://seerr.test', makeKeyLoader());
    await expect(client.discover('anime', 1)).rejects.toThrow('ECONNREFUSED');
    await expect(client.discover('movies', 1)).rejects.toThrow('ECONNREFUSED');
  });

  it('returns totalPages for search queries', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      jsonResponse({
        page: 2,
        totalPages: 8,
        totalResults: 153,
        results: [makeRawResult(10, 'tv', true)],
      })
    );

    const client = new SeerrClient('http://seerr.test', makeKeyLoader());
    const res = await client.search('madoka', 2);
    expect(res.page).toBe(2);
    expect(res.totalPages).toBe(8);
    expect(res.items).toHaveLength(1);
    expect(res.genres).toEqual([]);
  });
});
