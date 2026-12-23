import { afterEach, describe, expect, it, vi } from 'vitest';
import { arrRequest, TimeoutError, UnreachableError } from '../services/arrRequest.js';

describe('arrRequest', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('accepts an empty answer marked as JSON', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(null, { status: 204, headers: { 'Content-Type': 'application/json' } }),
      ),
    );
    await expect(
      arrRequest('http://bazarr/api/movies', 'key', { method: 'PATCH' }),
    ).resolves.toEqual({});
  });

  it('still reads a JSON answer', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ data: [1] })),
    );
    await expect(arrRequest('http://bazarr/api/movies', 'key')).resolves.toEqual({ data: [1] });
  });

  it('throws on non-JSON 200 responses', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response('<html>Login required</html>', {
            status: 200,
            headers: { 'Content-Type': 'text/html' },
          }),
      ),
    );
    await expect(arrRequest('http://sonarr/api/v3/series', 'key', { service: 'Sonarr' })).rejects.toThrow(
      /non-JSON/,
    );
  });

  it('throws on malformed JSON 200 responses', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response('{bad json', {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }),
      ),
    );
    await expect(arrRequest('http://sonarr/api/v3/series', 'key', { service: 'Sonarr' })).rejects.toThrow(
      /invalid JSON/,
    );
  });

  it('attaches a default timeout signal and combines it with caller signal', async () => {
    let seenSignal: AbortSignal | null | undefined;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init?: RequestInit) => {
        seenSignal = init?.signal;
        return Response.json({});
      }),
    );

    await arrRequest('http://sonarr/api/v3/series', 'key');
    expect(seenSignal).toBeInstanceOf(AbortSignal);
    expect(seenSignal?.aborted).toBe(false);

    const caller = new AbortController();
    caller.abort(new DOMException('cancelled', 'AbortError'));
    await arrRequest('http://sonarr/api/v3/series', 'key', { signal: caller.signal });
    expect(seenSignal?.aborted).toBe(true);
  });

  it('distinguishes TimeoutError from UnreachableError', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new DOMException('timed out', 'TimeoutError');
      }),
    );
    await expect(arrRequest('http://sonarr/api/v3/series', 'key', { service: 'Sonarr' })).rejects.toThrow(
      TimeoutError,
    );

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('fetch failed');
      }),
    );
    await expect(arrRequest('http://sonarr/api/v3/series', 'key', { service: 'Sonarr' })).rejects.toThrow(
      UnreachableError,
    );
  });
});
