import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_WATCH_THRESHOLDS,
  JellyfinClient,
  JellyfinError,
  resolveWatchThresholds,
} from '../services/jellyfinClient.js';

describe('JellyfinClient hardening', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('throws JellyfinError on authenticateByName failures with status code', async () => {
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response('Unauthorized', { status: 401 }))
      .mockResolvedValueOnce(new Response('Bad Gateway', { status: 502 }));

    const client = new JellyfinClient('http://127.0.0.1:8096');
    await expect(client.authenticateByName('mika', 'wrong')).rejects.toMatchObject({
      status: 401,
    });
    await expect(client.authenticateByName('mika', 'pw')).rejects.toBeInstanceOf(JellyfinError);
  });

  it('throws instead of returning [] when getItemImages or getLibraryEpisodes fail', async () => {
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response('error', { status: 500 }))
      .mockResolvedValueOnce(new Response('error', { status: 503 }));

    const client = new JellyfinClient('http://127.0.0.1:8096');
    await expect(client.getItemImages('tok', 'item-1')).rejects.toThrow('Jellyfin has a problem (500)');
    await expect(client.getLibraryEpisodes('u1', 'tok', 'lib')).rejects.toThrow('Jellyfin has a problem (503)');
  });

  it('keeps timeout signal when init.signal is undefined and combines when defined', async () => {
    const anySpy = vi.spyOn(AbortSignal, 'any');
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async () => Response.json({ Items: [] }));

    const client = new JellyfinClient('http://127.0.0.1:8096');
    await client.hasImportedMedia(
      'key',
      { tmdbId: 123, mediaType: 'movie', season: null, episodes: [] },
      undefined
    );
    expect(fetchSpy.mock.calls[0][1]?.signal).toBeInstanceOf(AbortSignal);
    expect(anySpy).not.toHaveBeenCalled();

    const controller = new AbortController();
    await client.hasImportedMedia(
      'key',
      { tmdbId: 123, mediaType: 'movie', season: null, episodes: [] },
      controller.signal
    );
    expect(anySpy).toHaveBeenCalledTimes(1);
    expect(String(fetchSpy.mock.calls[0][0])).toContain('AnyProviderIdEquals=tmdb.123');
  });

  it('passes AnyProviderIdEquals when reading movie DateCreated', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        Response.json({
          Items: [{ Id: 'm1', ProviderIds: { Tmdb: '55' }, DateCreated: '2026-01-01T00:00:00Z' }],
        })
      );

    const client = new JellyfinClient('http://127.0.0.1:8096');
    const date = await client.getMovieDateCreated('key', 55);
    expect(date).toBe('2026-01-01T00:00:00Z');
    expect(String(fetchSpy.mock.calls[0][0])).toContain('AnyProviderIdEquals=tmdb.55');
  });

  it('reads playback thresholds from /System/Configuration using the API key', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      Response.json({
        MinResumePct: 3,
        MaxResumePct: 92,
        MinResumeDurationSeconds: 180,
      })
    );

    const client = new JellyfinClient('http://127.0.0.1:8096');
    const thresholds = await client.getPlaybackThresholds('server-key');

    expect(thresholds).toEqual({
      minResumePct: 3,
      maxResumePct: 92,
      minResumeDurationSeconds: 180,
    });
    expect(String(fetchSpy.mock.calls[0][0])).toBe('http://127.0.0.1:8096/System/Configuration');
    const headers = fetchSpy.mock.calls[0][1]?.headers as Record<string, string>;
    expect(headers.Authorization).toContain('Token="server-key"');
  });

  it('preserves explicit zero values and fills defaults for missing or invalid fields', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      Response.json({
        MinResumePct: 0,
        MaxResumePct: 'bad',
        MinResumeDurationSeconds: -10,
      })
    );

    const client = new JellyfinClient('http://127.0.0.1:8096');
    expect(await client.getPlaybackThresholds('server-key')).toEqual({
      minResumePct: 0,
      maxResumePct: DEFAULT_WATCH_THRESHOLDS.maxResumePct,
      minResumeDurationSeconds: 0,
    });
  });

  it('caches playback thresholds for 5 minutes and refreshes after expiry', async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
      const fetchSpy = vi
        .spyOn(globalThis, 'fetch')
        .mockResolvedValueOnce(
          Response.json({ MinResumePct: 5, MaxResumePct: 88, MinResumeDurationSeconds: 240 })
        )
        .mockResolvedValueOnce(
          Response.json({ MinResumePct: 7, MaxResumePct: 95, MinResumeDurationSeconds: 300 })
        );

      const client = new JellyfinClient('http://127.0.0.1:8096');
      expect(await client.getPlaybackThresholds('server-key')).toEqual({
        minResumePct: 5,
        maxResumePct: 88,
        minResumeDurationSeconds: 240,
      });

      vi.advanceTimersByTime(4 * 60_000 + 59_000);
      expect(await client.getPlaybackThresholds('server-key')).toEqual({
        minResumePct: 5,
        maxResumePct: 88,
        minResumeDurationSeconds: 240,
      });
      expect(fetchSpy).toHaveBeenCalledTimes(1);

      vi.advanceTimersByTime(2_000);
      expect(await client.getPlaybackThresholds('server-key')).toEqual({
        minResumePct: 7,
        maxResumePct: 95,
        minResumeDurationSeconds: 300,
      });
      expect(fetchSpy).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('falls back to defaults without caching when API key is missing or Jellyfin fails', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response('busy', { status: 503 }))
      .mockRejectedValueOnce(new Error('network down'))
      .mockResolvedValueOnce(
        Response.json({ MinResumePct: 4, MaxResumePct: 91, MinResumeDurationSeconds: 200 })
      );

    const client = new JellyfinClient('http://127.0.0.1:8096');
    expect(await client.getPlaybackThresholds('')).toEqual(DEFAULT_WATCH_THRESHOLDS);
    expect(fetchSpy).not.toHaveBeenCalled();

    expect(await client.getPlaybackThresholds('server-key')).toEqual(DEFAULT_WATCH_THRESHOLDS);
    expect(await client.getPlaybackThresholds('server-key')).toEqual(DEFAULT_WATCH_THRESHOLDS);
    expect(await client.getPlaybackThresholds('server-key')).toEqual({
      minResumePct: 4,
      maxResumePct: 91,
      minResumeDurationSeconds: 200,
    });
    expect(fetchSpy).toHaveBeenCalledTimes(3);
  });

  it('preserves existing DTO metadata when writing DateCreated via setItemDateCreated', async () => {
    const existingDto = {
      Id: 'jf-m1',
      Name: 'Spirited Away',
      OriginalTitle: 'Sen to Chihiro',
      Overview: 'Keep me',
      Genres: ['Animation'],
      Tags: ['classic'],
      Studios: [{ Name: 'Studio Ghibli' }],
      ProviderIds: { Tmdb: '129' },
      DateCreated: '2026-12-01T00:00:00.000Z',
    };
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(Response.json({ Items: [existingDto] }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(
        Response.json({
          Items: [{ ...existingDto, DateCreated: '2024-05-01T10:00:00.0000000Z' }],
        })
      );

    const client = new JellyfinClient('http://127.0.0.1:8096');
    const updated = await client.setItemDateCreated('api-key', 'jf-m1', '2024-05-01T10:00:00.000Z');
    expect(updated).toBe(true);
    expect(String(fetchSpy.mock.calls[0][0])).toContain('Ids=jf-m1');
    expect(String(fetchSpy.mock.calls[1][0])).toBe('http://127.0.0.1:8096/Items/jf-m1');
    expect(fetchSpy.mock.calls[1][1]?.method).toBe('POST');
    const body = JSON.parse(String(fetchSpy.mock.calls[1][1]?.body)) as Record<string, unknown>;
    expect(body).toMatchObject({
      Id: 'jf-m1',
      Name: 'Spirited Away',
      Overview: 'Keep me',
      Genres: ['Animation'],
      Tags: ['classic'],
      DateCreated: '2024-05-01T10:00:00.000Z',
    });

    // Matching timestamp skips redundant POST
    const alreadySynced = await client.setItemDateCreated(
      'api-key',
      'jf-m1',
      '2024-05-01T10:00:00.000Z'
    );
    expect(alreadySynced).toBe(true);
    expect(fetchSpy).toHaveBeenCalledTimes(3);
  });

  it('looks up movie, series, season 0, and episode subset IDs via getMediaItemIds', async () => {
    const episodes = [
      { Id: 'ep-s0e1', ParentIndexNumber: 0, IndexNumber: 1 },
      { Id: 'ep-s1e1', ParentIndexNumber: 1, IndexNumber: 1 },
      { Id: 'ep-s1e2', ParentIndexNumber: 1, IndexNumber: 2 },
      { Id: 'ep-s2e1', ParentIndexNumber: 2, IndexNumber: 1 },
    ];
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        Response.json({ Items: [{ Id: 'movie-1', ProviderIds: { Tmdb: '55' } }] })
      )
      .mockResolvedValueOnce(
        Response.json({ Items: [{ Id: 'series-1', ProviderIds: { Tmdb: '77' } }] })
      )
      .mockResolvedValueOnce(Response.json({ Items: episodes }))
      .mockResolvedValueOnce(
        Response.json({ Items: [{ Id: 'series-1', ProviderIds: { Tmdb: '77' } }] })
      )
      .mockResolvedValueOnce(Response.json({ Items: episodes }))
      .mockResolvedValueOnce(
        Response.json({ Items: [{ Id: 'series-1', ProviderIds: { Tmdb: '77' } }] })
      )
      .mockResolvedValueOnce(Response.json({ Items: episodes }))
      .mockResolvedValueOnce(
        Response.json({ Items: [{ Id: 'series-1', ProviderIds: { Tmdb: '77' } }] })
      )
      .mockResolvedValueOnce(new Response('busy', { status: 503 }));

    const client = new JellyfinClient('http://127.0.0.1:8096');
    expect(await client.getMediaItemIds('key', { tmdbId: 55, mediaType: 'movie' })).toEqual([
      'movie-1',
    ]);
    expect(await client.getMediaItemIds('key', { tmdbId: 77, mediaType: 'tv' })).toEqual([
      'series-1',
      'ep-s0e1',
      'ep-s1e1',
      'ep-s1e2',
      'ep-s2e1',
    ]);
    expect(
      await client.getMediaItemIds('key', { tmdbId: 77, mediaType: 'tv', season: 0 })
    ).toEqual(['ep-s0e1']);
    expect(
      await client.getMediaItemIds('key', { tmdbId: 77, mediaType: 'tv', season: 1, episodes: [2] })
    ).toEqual(['ep-s1e2']);
    expect(
      await client.getMediaItemIds('key', { tmdbId: 77, mediaType: 'tv', season: 1 })
    ).toEqual([]);
  });

  it('reads movie added info and snapshot and avoids short-circuiting hasImportedMedia on replaced movie ID', async () => {
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        Response.json({
          Items: [
            {
              Id: 'jf-old',
              ProviderIds: { Tmdb: '55' },
              DateCreated: '2024-02-02T00:00:00Z',
              MediaSources: [{ Id: 's1', Path: '/movies/old.mkv', Size: 100 }],
            },
          ],
        })
      )
      .mockResolvedValueOnce(
        Response.json({
          Items: [
            {
              Id: 'jf-old',
              ProviderIds: { Tmdb: '55' },
              DateCreated: '2024-02-02T00:00:00Z',
              MediaSources: [{ Id: 's1', Path: '/movies/old.mkv', Size: 100 }],
            },
          ],
        })
      )
      .mockResolvedValueOnce(
        Response.json({
          Items: [
            {
              Id: 'jf-old',
              ProviderIds: { Tmdb: '55' },
              MediaSources: [{ Id: 's1', Path: '/movies/old.mkv', Size: 100 }],
            },
          ],
        })
      )
      .mockResolvedValueOnce(
        Response.json({
          Items: [
            {
              Id: 'jf-old',
              ProviderIds: { Tmdb: '55' },
              MediaSources: [{ Id: 's1', Path: '/movies/new.mkv', Size: 100 }],
            },
          ],
        })
      )
      .mockResolvedValueOnce(
        Response.json({
          Items: [
            {
              Id: 'jf-old',
              ProviderIds: { Tmdb: '55' },
              MediaSources: [{ Id: 's1', Path: '/movies/old.mkv', Size: 200 }],
            },
          ],
        })
      )
      .mockResolvedValueOnce(
        Response.json({
          Items: [
            {
              Id: 'jf-new',
              ProviderIds: { Tmdb: '55' },
            },
          ],
        })
      );

    const client = new JellyfinClient('http://127.0.0.1:8096');
    expect(await client.getMovieAddedInfo('key', 55)).toEqual({
      jellyfinId: 'jf-old',
      dateCreated: '2024-02-02T00:00:00Z',
    });
    expect(await client.getMovieMediaSnapshot('key', 55)).toEqual({
      jellyfinId: 'jf-old',
      dateCreated: '2024-02-02T00:00:00Z',
      path: '/movies/old.mkv',
      size: 100,
    });

    const query = {
      tmdbId: 55,
      mediaType: 'movie' as const,
      season: null,
      episodes: [],
      excludeJellyfinId: 'jf-old',
      previousMediaPath: '/movies/old.mkv',
      previousMediaSize: 100,
    };
    expect(await client.hasImportedMedia('key', query)).toBe(false);
    expect(await client.hasImportedMedia('key', query)).toBe(true);
    expect(await client.hasImportedMedia('key', query)).toBe(true);
    expect(await client.hasImportedMedia('key', query)).toBe(true);
  });

  it('throws JellyfinError with HTTP status on getUserViews, getLibraryItems, getItem, and getSeriesEpisodes', async () => {
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response('unauth', { status: 401 }))
      .mockResolvedValueOnce(new Response('forbidden', { status: 403 }))
      .mockResolvedValueOnce(new Response('missing', { status: 404 }))
      .mockResolvedValueOnce(new Response('unauth', { status: 401 }));

    const client = new JellyfinClient('http://127.0.0.1:8096');
    await expect(client.getUserViews('u1', 'tok')).rejects.toMatchObject({ status: 401 });
    await expect(client.getLibraryItems('u1', 'tok', 'v1')).rejects.toMatchObject({ status: 403 });
    await expect(client.getItem('u1', 'tok', 'item-1')).rejects.toMatchObject({ status: 404 });
    await expect(client.getSeriesEpisodes('u1', 'tok', 's-1')).rejects.toBeInstanceOf(JellyfinError);
  });

  it('ends the download when the sound is not read to the end', async () => {
    const cancel = vi.fn();
    const sound = new ReadableStream<Uint8Array>({
      pull: (controller) => controller.enqueue(new Uint8Array(4)),
      cancel,
    });
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response(sound));
    const client = new JellyfinClient('http://127.0.0.1:8096');
    for await (const chunk of await client.openSpeechAudio('key', 'm1', 's1', 16_000)) {
      expect(chunk).toHaveLength(4);
      break;
    }
    expect(cancel).toHaveBeenCalledTimes(1);
  });

  it('resolveWatchThresholds ensures cold keys and falls back to user token', async () => {
    const custom = { minResumePct: 2, maxResumePct: 85, minResumeDurationSeconds: 60 };
    const getPlaybackThresholds = vi.fn(async () => custom);

    const ensured = {
      getKeys: () => ({ jellyfin: '' }),
      ensureKeys: vi.fn(async () => ({ jellyfin: 'ensured-key' })),
    };
    expect(await resolveWatchThresholds({ getPlaybackThresholds }, ensured, 'user-tok')).toEqual(
      custom
    );
    expect(ensured.ensureKeys).toHaveBeenCalledTimes(1);
    expect(getPlaybackThresholds).toHaveBeenCalledWith('ensured-key');

    const empty = {
      getKeys: () => ({ jellyfin: '' }),
      ensureKeys: vi.fn(async () => ({ jellyfin: '' })),
    };
    expect(await resolveWatchThresholds({ getPlaybackThresholds }, empty, 'user-tok')).toEqual(
      custom
    );
    expect(getPlaybackThresholds).toHaveBeenCalledWith('user-tok');

    expect(await resolveWatchThresholds({ getPlaybackThresholds }, empty, '')).toEqual(
      DEFAULT_WATCH_THRESHOLDS
    );
  });
});

describe('JellyfinClient.moveLibraryAccess', () => {
  afterEach(() => vi.restoreAllMocks());

  it('finds the old library however its id is written', async () => {
    const saved: { EnabledFolders: string[] }[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      if (init?.method === 'POST') {
        saved.push(JSON.parse(String(init.body)));
        return new Response(null, { status: 204 });
      }
      const user = {
        Id: 'u1',
        Name: 'Mika',
        Policy: { EnableAllFolders: false, EnabledFolders: ['aabbccdd', 'other'] },
      };
      return Response.json(String(input).endsWith('/Users') ? [user] : user);
    });
    await new JellyfinClient('http://127.0.0.1:8096').moveLibraryAccess('key', 'AABB-CCDD', 'new');
    expect(saved).toMatchObject([{ EnabledFolders: ['new', 'other'] }]);
  });
});

describe('JellyfinClient.forget', () => {
  afterEach(() => vi.restoreAllMocks());

  it('asks the new server for its settings', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async () => Response.json({ MaxResumePct: 80, MinResumePct: 5 }));
    const client = new JellyfinClient('http://127.0.0.1:8096');
    await client.getPlaybackThresholds('key');
    await client.getPlaybackThresholds('key');
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    client.forget();
    await client.getPlaybackThresholds('key');
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });
});
