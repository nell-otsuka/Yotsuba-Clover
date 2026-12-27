import { afterEach, describe, expect, it, vi } from 'vitest';
import { isNoAnswer } from '../../hooks/useLibrary';
import { ApiError, apiFetch } from '../client';

describe('apiFetch', () => {
  afterEach(() => vi.unstubAllGlobals());

  const fail = (answer: () => Promise<Response>) => {
    vi.stubGlobal('fetch', vi.fn(answer));
    return apiFetch('/api/library').catch((err: Error) => err);
  };

  it('says that Yotsuba does not answer when nothing or only a proxy does', async () => {
    const away = await fail(() => Promise.reject(new TypeError('Failed to fetch')));
    expect(away).toMatchObject({ message: 'Yotsuba does not answer' });
    expect(isNoAnswer(away)).toBe(true);

    const proxy = await fail(async () => new Response('<html>', { status: 502 }));
    expect(proxy).toMatchObject({ message: 'Yotsuba does not answer (502)', status: 502 });
  });

  it('keeps the reason of the server, and a request that was called off', async () => {
    const refused = await fail(async () => Response.json({ error: 'Not found' }, { status: 404 }));
    expect(refused).toBeInstanceOf(ApiError);
    expect(refused).toMatchObject({ message: 'Not found', status: 404 });

    const aborted = new DOMException('Aborted', 'AbortError');
    expect(await fail(() => Promise.reject(aborted))).toBe(aborted);
  });
});
