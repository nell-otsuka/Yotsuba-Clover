import { afterEach, describe, expect, it, vi } from 'vitest';
import { arrRequest } from '../services/arrRequest.js';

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
});
