import { afterEach, describe, expect, it, vi } from 'vitest';
import { isNoAnswer } from '../../hooks/useLibrary';
import { authApi } from '../authApi';
import { ApiError, apiFetch } from '../client';
import { libraryApi } from '../libraryApi';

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

    const signedOut = await fail(async () =>
      Response.json({ error: 'AniList signed you out', tokenExpired: true }, { status: 401 })
    );
    expect(signedOut).toMatchObject({ status: 401, tokenExpired: true });
    expect(refused).toMatchObject({ tokenExpired: false });

    const aborted = new DOMException('Aborted', 'AbortError');
    expect(await fail(() => Promise.reject(aborted))).toBe(aborted);
  });
});

describe('what is sent', () => {
  afterEach(() => vi.unstubAllGlobals());

  const watchFetch = () => {
    const send = vi.fn(async (_path: string, _init?: RequestInit) => Response.json({ ok: true }));
    vi.stubGlobal('fetch', send);
    return send;
  };

  it('leaves the AniList account out of the profile', async () => {
    const send = watchFetch();
    await authApi.updateMyProfile({
      accent: 'crimson',
      anilistConnected: false,
      anilistUsername: undefined,
      anilistHistory: false,
      anilistAutoSync: true,
    });
    expect(JSON.parse(String(send.mock.calls[0][1]?.body))).toEqual({
      accent: 'crimson',
      anilistAutoSync: true,
    });
  });

  it('says whether a movie or a series leaves the list', async () => {
    const send = watchFetch();
    await libraryApi.removeFromCatalog('tmdb-tv-5', 'tv', 5);
    expect(send.mock.calls[0][0]).toBe('/api/library/catalog/tmdb-tv-5?mediaType=tv&tmdbId=5');
  });
});
