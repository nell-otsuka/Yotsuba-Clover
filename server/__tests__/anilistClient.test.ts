import { afterEach, describe, expect, it, vi } from 'vitest';
import { AniListClient } from '../services/anilistClient.js';
import { AniListApiError } from '../services/anilistRequest.js';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('AniListClient', () => {
  it('passes a timeout signal and throws AniListApiError on HTML 502 responses instead of SyntaxError', async () => {
    let seenSignal: AbortSignal | null | undefined;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
      seenSignal = init?.signal;
      return new Response('<html><body>Bad Gateway</body></html>', {
        status: 502,
        headers: { 'Content-Type': 'text/html' },
      });
    });

    const client = new AniListClient();
    await expect(client.getViewer('tok')).rejects.toSatisfy((err: unknown) => {
      return (
        err instanceof AniListApiError &&
        err.status === 502 &&
        err.message === 'AniList API error (502)'
      );
    });
    expect(seenSignal).toBeTruthy();
  });

  it('queries searchAnime with perPage: 20', async () => {
    let sentBody = '';
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
      sentBody = String(init?.body || '');
      return new Response(JSON.stringify({ data: { Page: { media: [] } } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    const client = new AniListClient();
    await client.searchAnime('tok', 'frieren');
    expect(sentBody).toContain('perPage: 20');
  });

  it('returns status: null instead of fabricating PLANNING when entry is absent and no update occurs', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          data: {
            Media: {
              id: 1,
              format: 'TV',
              episodes: 12,
              seasonYear: 2024,
              startDate: { year: 2024 },
              title: { english: 'Show', romaji: null, native: null },
              synonyms: [],
              coverImage: { medium: null },
              mediaListEntry: null,
            },
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );

    const client = new AniListClient();
    const res = await client.saveWatched('tok', 1, { episode: 99, isMovie: false });
    expect(res).toEqual({
      mediaId: 1,
      title: 'Show',
      progress: 0,
      status: null,
      changed: false,
    });
  });
});
