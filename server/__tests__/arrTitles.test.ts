import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ArrTitles } from '../services/downloads/arrTitles.js';
import { clearAnimeNameCache, findAnimeNames } from '../services/downloads/titleNames.js';
import { SeerrClient } from '../services/seerrClient.js';
import { ServiceKeyLoader } from '../services/serviceKeyLoader.js';
import { SeriesNumbers } from '../services/seriesNumbers.js';

describe('ArrTitles', () => {
  beforeEach(() => {
    vi.useRealTimers();
  });
  afterEach(() => {
    clearAnimeNameCache();
    vi.unstubAllGlobals();
  });

  const makeTitles = (own: Partial<SeerrClient>) => {
    const seerr = { isOn: true, ...own } as SeerrClient;
    const ids = { load: async () => {}, findTvdb: () => undefined, findTmdb: () => undefined };
    return new ArrTitles(
      { sonarr: 'http://sonarr', radarr: 'http://radarr' },
      { getKeys: () => ({ sonarr: 'sk', radarr: 'rk' }) } as unknown as ServiceKeyLoader,
      seerr,
      new SeriesNumbers(seerr, ids)
    );
  };

  it('does not mark a pre-existing series matched by tvdbId as newly added', async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url.endsWith('/api/v3/series')) {
        // First call (findExisting by tmdbId) returns a series missing tmdbId, second (by tvdbId) matches
        return Response.json([{ id: 42, title: 'Frieren', year: 2023, tvdbId: 999, seasons: [] }]);
      }
      if (url.includes('episode?seriesId=42')) {
        return Response.json([{ id: 1, seasonNumber: 1, episodeNumber: 1, hasFile: false, episodeFileId: 0 }]);
      }
      if (url.endsWith('/api/v3/series/42')) {
        return Response.json({ id: 42, title: 'Frieren', year: 2023, tvdbId: 999, seasons: [] });
      }
      return Response.json([]);
    });
    vi.stubGlobal('fetch', fetchMock);

    const titles = makeTitles({
      getTvdbId: vi.fn(async () => 999),
      findTmdbId: vi.fn(async () => undefined),
      getOriginalTitle: vi.fn(async () => null),
    });
    const info = await titles.describe({ tmdbId: 123, format: 'tv', title: 'Frieren' });
    expect(info.arrId).toBe(42);
    expect(info.added).toBe(false);
  });

  it('falls back to Sonarr tmdb: lookup when Seerr is down', async () => {
    const posted: unknown[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        if (init?.method === 'POST' && url.endsWith('/api/v3/series')) {
          posted.push(JSON.parse(String(init.body)));
          return Response.json({ id: 50, title: 'Show', year: 2025, seasons: [] });
        }
        if (url.includes('series/lookup?term=tmdb:555')) {
          return Response.json([{ id: 0, tmdbId: 555, tvdbId: 777, title: 'Show', year: 2025, seasons: [] }]);
        }
        if (url.endsWith('/api/v3/series')) return Response.json([]);
        if (url.endsWith('/api/v3/rootfolder')) return Response.json([{ path: '/tv' }]);
        if (url.endsWith('/api/v3/qualityprofile')) return Response.json([{ id: 3, name: 'HD' }]);
        if (url.includes('episode?seriesId=50')) {
          return Response.json([{ id: 1, seasonNumber: 1, episodeNumber: 1, hasFile: false, episodeFileId: 0 }]);
        }
        if (url.endsWith('/api/v3/series/50')) {
          return Response.json({ id: 50, title: 'Show', year: 2025, seasons: [] });
        }
        return Response.json([]);
      })
    );

    const titles = makeTitles({
      getTvdbId: vi.fn(async () => {
        throw new Error('Seerr down');
      }),
      getSeriesDefaults: vi.fn(async () => ({
        rootFolderPath: '/tv',
        qualityProfileId: 3,
        seriesType: 'standard',
        seasonFolder: true,
      })),
    });

    const info = await titles.describe({ tmdbId: 555, format: 'tv', title: 'Show' });
    expect(info.arrId).toBe(50);
    expect(info.added).toBe(true);
    expect(posted).toHaveLength(1);
  });

  it('throws clearly when Seerr defaults are missing instead of falling back to folders[0]', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.includes('movie?tmdbId=10')) return Response.json([]);
        if (url.includes('movie/lookup/tmdb?tmdbId=10')) {
          return Response.json({ id: 0, title: 'Film', year: 2024 });
        }
        if (url.endsWith('/api/v3/rootfolder')) return Response.json([{ path: '/movies' }]);
        if (url.endsWith('/api/v3/qualityprofile')) return Response.json([{ id: 1, name: 'Any' }]);
        if (url.endsWith('/api/v3/movie')) return Response.json([]);
        return Response.json([]);
      })
    );

    const titles = makeTitles({
      getMovieDefaults: vi.fn(async () => {
        throw new Error('Seerr down');
      }),
    });

    await expect(
      titles.addMovie({ tmdbId: 10, format: 'movie', title: 'Film' })
    ).rejects.toThrow(/Choose a default folder/);
  });

  it.each([
    ['movie', '/films', 4],
    ['anime-movie', '/anime-films', 7],
    ['movie', '/anime-films', 7, '/anime-films/'],
    ['movie', '/old', 4, '/old'],
  ])('puts a new %s in %s when there is no Seerr', async (format, path, profile, folder?: string) => {
    const posted: unknown[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        if (init?.method === 'POST') {
          posted.push(JSON.parse(String(init.body)));
          return Response.json({ id: 5 });
        }
        if (url.includes('tmdbId=')) return Response.json(url.includes('lookup') ? { title: 'Film' } : []);
        if (url.endsWith('/rootfolder')) {
          return Response.json([{ path: '/old' }, { path: '/films' }, { path: '/anime-films' }]);
        }
        if (url.endsWith('/qualityprofile')) return Response.json([{ id: 1 }, { id: 4 }, { id: 7 }]);
        return Response.json([
          { id: 1, path: '/films/A', qualityProfileId: 4 },
          { id: 2, path: '/anime-films/B', qualityProfileId: 7 },
        ]);
      })
    );
    const titles = makeTitles({
      isOn: false,
      getMovieDefaults: vi.fn(async () => {
        throw new Error('Seerr is not connected');
      }),
    });
    await titles.addMovie({ tmdbId: 10, format, title: 'Film', folder } as never);
    expect(posted).toEqual([
      expect.objectContaining({ rootFolderPath: path, qualityProfileId: profile }),
    ]);
  });

  it('says so when the chosen folder is gone', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) =>
        Response.json(url.endsWith('/rootfolder') ? [{ path: '/films' }] : [])
      )
    );
    const titles = makeTitles({
      getMovieDefaults: vi.fn(async () => ({
        rootFolderPath: '/films',
        qualityProfileId: 1,
        minimumAvailability: undefined,
      })),
    });
    await expect(
      titles.addMovie({ tmdbId: 10, format: 'movie', title: 'Film', folder: '/gone' })
    ).rejects.toThrow('The folder "/gone" was not found in Radarr');
  });

  it('queries Radarr by ?tmdbId= and serializes concurrent addMovie calls', async () => {
    let exists = false;
    let postCount = 0;
    const seenUrls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        seenUrls.push(url);
        if (url.includes('movie?tmdbId=77')) {
          return Response.json(exists ? [{ id: 88, tmdbId: 77, title: 'Movie', year: 2024 }] : []);
        }
        if (url.includes('movie/lookup/tmdb?tmdbId=77')) {
          return Response.json({ id: 0, tmdbId: 77, title: 'Movie', year: 2024 });
        }
        if (url.endsWith('/api/v3/rootfolder')) return Response.json([{ path: '/movies' }]);
        if (url.endsWith('/api/v3/qualityprofile')) return Response.json([{ id: 2, name: 'HD' }]);
        if (url.endsWith('/api/v3/movie') && (!init?.method || init.method === 'GET')) {
          return Response.json([]);
        }
        if (url.endsWith('/api/v3/movie') && init?.method === 'POST') {
          postCount++;
          exists = true;
          await new Promise((r) => setTimeout(r, 20));
          return Response.json({ id: 88, tmdbId: 77, title: 'Movie', year: 2024 });
        }
        return Response.json([]);
      })
    );

    const titles = makeTitles({
      getMovieDefaults: vi.fn(async () => ({
        rootFolderPath: '/movies',
        qualityProfileId: 2,
        minimumAvailability: 'released',
      })),
    });

    const [first, second] = await Promise.all([
      titles.addMovie({ tmdbId: 77, format: 'movie', title: 'Movie' }),
      titles.addMovie({ tmdbId: 77, format: 'movie', title: 'Movie' }),
    ]);

    expect(first).toBe(88);
    expect(second).toBe(88);
    expect(postCount).toBe(1);
    expect(seenUrls.some((u) => u.includes('/api/v3/movie?tmdbId=77'))).toBe(true);
  });

  it('cleans up newly added series when waitForEpisodes times out', async () => {
    vi.useFakeTimers();
    const deleted: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        if (init?.method === 'DELETE') {
          deleted.push(url);
          return Response.json({});
        }
        if (url.endsWith('/api/v3/series') && init?.method === 'POST') {
          return Response.json({ id: 99, title: 'Empty', year: 2026, seasons: [] });
        }
        if (url.includes('series/lookup?term=tvdb:444')) {
          return Response.json([{ id: 0, tvdbId: 444, title: 'Empty', year: 2026, seasons: [] }]);
        }
        if (url.endsWith('/api/v3/series')) return Response.json([]);
        if (url.endsWith('/api/v3/rootfolder')) return Response.json([{ path: '/tv' }]);
        if (url.endsWith('/api/v3/qualityprofile')) return Response.json([{ id: 1, name: 'HD' }]);
        if (url.endsWith('/api/v3/series/99')) {
          return Response.json({ id: 99, title: 'Empty', year: 2026, seasons: [] });
        }
        if (url.includes('episode?seriesId=99')) {
          return Response.json([]);
        }
        return Response.json([]);
      })
    );

    const titles = makeTitles({
      getTvdbId: vi.fn(async () => 444),
      getSeriesDefaults: vi.fn(async () => ({
        rootFolderPath: '/tv',
        qualityProfileId: 1,
        seriesType: 'standard',
        seasonFolder: true,
      })),
    });

    const promise = titles.describe({ tmdbId: 333, format: 'tv', title: 'Empty' });
    const caught = promise.catch((err: unknown) => err);
    await vi.advanceTimersByTimeAsync(35_000);
    const err = await caught;
    expect(err).toBeInstanceOf(Error);
    expect((err as Error).message).toMatch(/does not know any episodes/);
    expect(deleted.some((u) => u.includes('/api/v3/series/99?deleteFiles=false'))).toBe(true);
  });

  it('caches AniList lookups and rejects unrelated anime airing within +/-3 days as season aliases', async () => {
    let anilistCalls = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url === 'https://graphql.anilist.co') {
          anilistCalls++;
          return Response.json({
            data: {
              Page: {
                media: [
                  {
                    title: { romaji: 'Bakemonogatari', english: 'Bakemonogatari', native: '化物語' },
                    startDate: { year: 2009, month: 7, day: 3 },
                  },
                  {
                    title: { romaji: 'Nisemonogatari', english: 'Nisemonogatari', native: '偽物語' },
                    startDate: { year: 2012, month: 1, day: 8 },
                  },
                  {
                    title: { romaji: 'Completely Unrelated Show', english: 'Unrelated', native: '別作品' },
                    startDate: { year: 2012, month: 1, day: 9 },
                  },
                ],
              },
            },
          });
        }
        if (url.endsWith('/api/v3/series')) {
          return Response.json([
            { id: 42, tmdbId: 46195, title: 'Monogatari', year: 2009, seasons: [], alternateTitles: [] },
          ]);
        }
        if (url.includes('episode?seriesId=42')) {
          return Response.json([
            { id: 1, seasonNumber: 1, episodeNumber: 1, airDate: '2009-07-03', hasFile: false, episodeFileId: 0 },
            { id: 2, seasonNumber: 2, episodeNumber: 1, airDate: '2012-01-08', hasFile: false, episodeFileId: 0 },
          ]);
        }
        return Response.json([]);
      })
    );

    const titles = makeTitles({
      getOriginalTitle: vi.fn(async () => '化物語'),
    });
    const info = await titles.describe({ tmdbId: 46195, format: 'anime-series', title: 'Monogatari' });
    const names = info.names.map((n) => n.title);
    expect(names).toContain('Nisemonogatari');
    expect(names).not.toContain('Completely Unrelated Show');
    expect(names).not.toContain('Unrelated');

    await findAnimeNames('化物語');
    expect(anilistCalls).toBe(1);
  });
});
