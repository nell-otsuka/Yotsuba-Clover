import { describe, expect, it, vi } from 'vitest';
import { fetchExternalArtwork } from '../services/artworkSources.js';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('fetchExternalArtwork', () => {
  it('collects Primary covers from AniList, Kitsu, and TVMaze', async () => {
    const fetchAniList = vi.fn().mockResolvedValue(
      jsonResponse({
        data: {
          Page: {
            media: [
              {
                title: { english: 'Frieren', romaji: 'Sousou no Frieren', native: '葬送のフリーレン' },
                startDate: { year: 2023 },
                coverImage: {
                  extraLarge: 'https://anilist.example/frieren-xl.jpg',
                  large: 'https://anilist.example/frieren-l.jpg',
                },
                bannerImage: 'https://anilist.example/frieren-banner.jpg',
              },
            ],
          },
        },
      })
    );

    const fetchMock = vi.fn(async (rawUrl: string | URL | Request) => {
      const url = String(rawUrl);
      if (url.startsWith('https://kitsu.io/')) {
        return jsonResponse({
          data: [
            {
              attributes: {
                canonicalTitle: 'Frieren',
                startDate: '2023-09-29',
                posterImage: {
                  original: 'https://kitsu.example/poster-orig.jpg',
                  medium: 'https://kitsu.example/poster-med.jpg',
                  meta: { dimensions: { original: { width: 1000, height: 1500 } } },
                },
                coverImage: {
                  original: 'https://kitsu.example/cover-orig.jpg',
                  small: 'https://kitsu.example/cover-sm.jpg',
                },
              },
            },
          ],
        });
      }
      if (url.includes('api.tvmaze.com/lookup/shows?thetvdb=424536')) {
        return jsonResponse({ id: 700, name: 'Frieren', premiered: '2023-09-29' });
      }
      if (url.includes('api.tvmaze.com/shows/700/images')) {
        return jsonResponse([
          {
            type: 'poster',
            resolutions: {
              original: { url: 'https://tvmaze.example/poster.jpg', width: 680, height: 1000 },
              medium: { url: 'https://tvmaze.example/poster-m.jpg', width: 210, height: 295 },
            },
          },
          {
            type: 'background',
            resolutions: {
              original: { url: 'https://tvmaze.example/bg.jpg', width: 1920, height: 1080 },
            },
          },
        ]);
      }
      return new Response(null, { status: 404 });
    });

    const results = await fetchExternalArtwork(
      {
        name: 'Frieren',
        mediaType: 'tv',
        year: 2023,
        ids: { Tvdb: '424536' },
        exact: true,
      },
      'Primary',
      { fetch: fetchMock as unknown as typeof fetch, fetchAniList }
    );

    expect(results.map((r) => [r.provider, r.url])).toEqual([
      ['AniList', 'https://anilist.example/frieren-xl.jpg'],
      ['Kitsu', 'https://kitsu.example/poster-orig.jpg'],
      ['TVMaze', 'https://tvmaze.example/poster.jpg'],
    ]);
    expect(results.find((r) => r.provider === 'TVMaze')).toMatchObject({
      width: 680,
      height: 1000,
    });
  });

  it('collects Backdrop art from AniList, Kitsu, and TVMaze and ignores failed providers', async () => {
    const fetchAniList = vi.fn().mockResolvedValue(
      jsonResponse({
        data: {
          Page: {
            media: [
              {
                title: { english: 'Frieren' },
                startDate: { year: 2023 },
                bannerImage: 'https://anilist.example/frieren-banner.jpg',
              },
            ],
          },
        },
      })
    );

    const fetchMock = vi.fn(async (rawUrl: string | URL | Request) => {
      const url = String(rawUrl);
      if (url.startsWith('https://kitsu.io/')) {
        throw new Error('network down');
      }
      if (url.includes('api.tvmaze.com/search/shows')) {
        return jsonResponse([{ show: { id: 700, name: 'Frieren', premiered: '2023-09-29' } }]);
      }
      if (url.includes('api.tvmaze.com/shows/700/images')) {
        return jsonResponse([
          {
            type: 'background',
            resolutions: {
              original: { url: 'https://tvmaze.example/bg-1080.jpg', width: 1920, height: 1080 },
            },
          },
        ]);
      }
      return new Response(null, { status: 500 });
    });

    const results = await fetchExternalArtwork(
      { name: 'Frieren', mediaType: 'tv', exact: false },
      'Backdrop',
      { fetch: fetchMock as unknown as typeof fetch, fetchAniList }
    );

    expect(results.map((r) => [r.provider, r.url])).toEqual([
      ['AniList', 'https://anilist.example/frieren-banner.jpg'],
      ['TVMaze', 'https://tvmaze.example/bg-1080.jpg'],
    ]);
  });

  const anilistWith = (...media: object[]) => vi.fn().mockResolvedValue(jsonResponse({ data: { Page: { media } } }));
  const entry = (english: string, year: number, format = 'TV') => ({
    title: { english }, format, startDate: { year }, coverImage: { extraLarge: `https://a.example/${english}-${year}-${format}.jpg` },
  });
  const nothing = vi.fn(async () => jsonResponse([])) as unknown as typeof fetch;

  it('takes only the wanted title: no longer name, other year, or film of a series', async () => {
    const fetchAniList = anilistWith(
      entry('Paper Fox', 2021),
      entry('Paper Fox Returns', 2021),
      entry('Paper Fox', 1998),
      entry('Paper Fox', 2021, 'MOVIE')
    );
    const query = { name: 'Paper Fox', year: 2021, mediaType: 'tv' as const };
    const exact = await fetchExternalArtwork({ ...query, exact: true }, 'Primary', { fetch: nothing, fetchAniList });
    expect(exact.map((image) => image.caption)).toEqual(['Paper Fox (2021)']);
    expect(exact[0].url).toContain('-TV');
  });

  it('shows every hit when a name was typed', async () => {
    const fetchAniList = anilistWith(entry('Paper Fox', 2021), entry('Paper Fox Returns', 2023));
    const found = await fetchExternalArtwork({ name: 'paper' }, 'Primary', { fetch: nothing, fetchAniList });
    expect(found).toHaveLength(2);
  });

  it('does not wait for a source that hangs', async () => {
    vi.useFakeTimers();
    try {
      const fetchAniList = vi.fn(() => new Promise<Response>(() => undefined));
      const kitsu = vi.fn(async (url: unknown) =>
        jsonResponse(
          String(url).includes('kitsu')
            ? { data: [{ attributes: { canonicalTitle: 'Paper Fox', posterImage: { original: 'https://k.example/p.jpg' } } }] }
            : []
        )
      ) as unknown as typeof fetch;
      const asking = fetchExternalArtwork({ name: 'Paper Fox' }, 'Primary', { fetch: kitsu, fetchAniList });
      await vi.advanceTimersByTimeAsync(5000);
      expect((await asking).map((image) => image.provider)).toEqual(['Kitsu']);
    } finally {
      vi.useRealTimers();
    }
  });
});
