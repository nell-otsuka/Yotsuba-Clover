import { afterEach, describe, expect, it, vi } from 'vitest';
import { subtitlesApi } from '../subtitlesApi';

function mockJsonResponse(body: unknown) {
  const fetchMock = vi.fn().mockImplementation(() =>
    Promise.resolve(
      new Response(JSON.stringify(body), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    )
  );
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

describe('subtitlesApi', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('includes season=0 and episode in state and search query parameters', async () => {
    const fetchMock = mockJsonResponse({ providers: [], tracks: [], results: [] });

    await subtitlesApi.getState({
      tmdbId: 42,
      format: 'anime-series',
      jellyfinItemId: 'ep-0',
      season: 0,
      episode: 1,
    });
    await subtitlesApi.search({
      tmdbId: 42,
      format: 'anime-series',
      jellyfinItemId: 'ep-0',
      season: 0,
      episode: 1,
    });

    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      '/api/subtitles/state?tmdbId=42&format=anime-series&jellyfinItemId=ep-0&season=0&episode=1'
    );
    expect(fetchMock.mock.calls[1]?.[0]).toBe(
      '/api/subtitles/search?tmdbId=42&format=anime-series&jellyfinItemId=ep-0&season=0&episode=1'
    );
  });

  it('omits season and episode when undefined and preserves season=0 for series state', async () => {
    const fetchMock = mockJsonResponse({ providers: [], tracks: [], totalEpisodes: 1 });

    await subtitlesApi.getState({
      tmdbId: 99,
      format: 'movie',
      jellyfinItemId: 'mov-1',
    });
    await subtitlesApi.getSeriesState('series-1', 0);

    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      '/api/subtitles/state?tmdbId=99&format=movie&jellyfinItemId=mov-1'
    );
    expect(fetchMock.mock.calls[1]?.[0]).toBe(
      '/api/subtitles/series-state?seriesJellyfinId=series-1&season=0'
    );
  });

  it('sends jellyfinItemId and path on remove for Season 0 episodes', async () => {
    const fetchMock = mockJsonResponse({ ok: true });

    await subtitlesApi.remove(
      {
        tmdbId: 42,
        format: 'tv',
        jellyfinItemId: 'ep-0',
        season: 0,
        episode: 2,
      },
      {
        language: 'en',
        forced: false,
        hi: false,
        path: '/data/media/s00e02.en.srt',
      }
    );

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/subtitles');
    expect(init.method).toBe('DELETE');
    expect(JSON.parse(String(init.body))).toEqual({
      tmdbId: 42,
      format: 'tv',
      jellyfinItemId: 'ep-0',
      season: 0,
      episode: 2,
      language: 'en',
      forced: false,
      hi: false,
      path: '/data/media/s00e02.en.srt',
    });
  });
});
