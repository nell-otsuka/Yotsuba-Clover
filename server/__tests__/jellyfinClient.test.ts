import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_WATCH_THRESHOLDS,
  JellyfinClient,
  JellyfinError,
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

  it('throws instead of returning [] when getItemImages or getResumeItems fail', async () => {
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response('error', { status: 500 }))
      .mockResolvedValueOnce(new Response('error', { status: 503 }));

    const client = new JellyfinClient('http://127.0.0.1:8096');
    await expect(client.getItemImages('tok', 'item-1')).rejects.toThrow('Failed to load item images (500)');
    await expect(client.getResumeItems('u1', 'tok')).rejects.toThrow('Failed to load resume items (503)');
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
});
