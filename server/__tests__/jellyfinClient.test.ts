import { afterEach, describe, expect, it, vi } from 'vitest';
import { JellyfinClient, JellyfinError } from '../services/jellyfinClient.js';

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
});
