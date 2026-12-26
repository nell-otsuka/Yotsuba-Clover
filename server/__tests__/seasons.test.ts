import { afterEach, describe, expect, it, vi } from 'vitest';
import { SeerrClient } from '../services/seerrClient.js';
import { ServiceKeyLoader } from '../services/serviceKeyLoader.js';

const keys = { getKeys: () => ({ seerr: 'k' }) } as unknown as ServiceKeyLoader;
const seerr = () => new SeerrClient('http://seerr', keys);

function stubServices(respond: (path: string) => unknown) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      const path = url.replace(/^http:\/\/\w+\/api\/v\d\//, '');
      return Response.json(respond(path) ?? {});
    })
  );
}

describe('seasons', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('lists every season of a long series', async () => {
    const numbers = Array.from({ length: 23 }, (_, i) => i);
    stubServices((path) =>
      path.includes('/season/')
        ? { episodes: [{ episodeNumber: 1, seasonNumber: Number(path.split('/').pop()) }] }
        : { seasons: numbers.map((seasonNumber) => ({ seasonNumber })) }
    );
    const detail = await seerr().getMediaDetail('tv', 1);
    expect(detail?.episodes.map((e) => e.season)).toEqual(numbers);
    expect(detail?.seasonsCount).toBe(22);
  });

  it('stays complete when only the specials cannot be read', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) =>
        url.endsWith('/season/0')
          ? new Response('', { status: 500 })
          : Response.json(
              url.includes('/season/')
                ? { episodes: [{ episodeNumber: 1, seasonNumber: 1 }] }
                : { seasons: [{ seasonNumber: 0 }, { seasonNumber: 1 }] }
            )
      )
    );
    const detail = await seerr().getMediaDetail('tv', 1);
    expect(detail?.incomplete).toBeUndefined();
    expect(detail?.episodes).toHaveLength(1);
  });

  it('knows whether Seerr counts seasons like Sonarr', async () => {
    stubServices(() => ({ tv: 'tvdb', anime: 'tmdb' }));
    expect(await seerr().hasSonarrSeasons()).toBe(false);
    stubServices(() => ({ tv: 'tvdb', anime: 'tvdb' }));
    expect(await seerr().hasSonarrSeasons()).toBe(true);
  });
});
