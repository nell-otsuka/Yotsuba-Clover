import { describe, expect, it, vi } from 'vitest';
import { fetchExternalArtwork } from '../services/artworkSources.js';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('fetchExternalArtwork', () => {
  it('collects Primary covers from AniList, Kitsu, MyAnimeList (including /pictures), and TVMaze', async () => {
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
      if (url.includes('api.jikan.moe/v4/anime?')) {
        return jsonResponse({
          data: [
            {
              mal_id: 52991,
              title: 'Sousou no Frieren',
              title_english: 'Frieren',
              year: 2023,
              images: {
                jpg: {
                  large_image_url: 'https://mal.example/main-l.jpg',
                  image_url: 'https://mal.example/main.jpg',
                },
              },
            },
          ],
        });
      }
      if (url.includes('api.jikan.moe/v4/anime/52991/pictures')) {
        return jsonResponse({
          data: [
            {
              jpg: {
                large_image_url: 'https://mal.example/keyvisual-2.jpg',
                image_url: 'https://mal.example/keyvisual-2-sm.jpg',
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
      ['MyAnimeList', 'https://mal.example/main-l.jpg'],
      ['MyAnimeList', 'https://mal.example/keyvisual-2.jpg'],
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
});
