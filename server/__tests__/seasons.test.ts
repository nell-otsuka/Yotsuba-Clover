import { afterEach, describe, expect, it, vi } from 'vitest';
import { ArrClient } from '../services/arrClient.js';
import { QbitClient } from '../services/qbitClient.js';
import { SeerrClient } from '../services/seerrClient.js';
import { ServiceKeyLoader } from '../services/serviceKeyLoader.js';

const keys = { getKeys: () => ({ sonarr: 'k', seerr: 'k' }) } as unknown as ServiceKeyLoader;
const seerr = () => new SeerrClient('http://seerr', keys);

function stubServices(respond: (path: string) => unknown) {
  const sent: { method: string; path: string; body: unknown }[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit = {}) => {
      const path = url.replace(/^http:\/\/\w+\/api\/v\d\//, '');
      if (init.method && init.method !== 'GET') {
        sent.push({ method: init.method, path, body: JSON.parse(String(init.body)) });
      }
      return Response.json(respond(path) ?? {});
    })
  );
  return sent;
}

describe('seasons', () => {
  afterEach(() => vi.unstubAllGlobals());

  const arr = () =>
    new ArrClient(
      { sonarr: 'http://sonarr', radarr: '', prowlarr: '', bazarr: '' },
      keys,
      {} as QbitClient,
      seerr()
    );

  it('searches only the chosen seasons of a series', async () => {
    const season = (seasonNumber: number, monitored: boolean) => ({ seasonNumber, monitored });
    const sent = stubServices(() => [
      { id: 7, tmdbId: 1, title: 'Bleach', seasons: [season(1, false), season(2, false), season(17, false)] },
    ]);
    await arr().downloadSeasons({ tmdbId: 1, title: 'Bleach', seasons: [2, 17] });
    expect(sent[0].body).toMatchObject({
      monitored: true,
      seasons: [season(1, false), season(2, true), season(17, true)],
    });
    expect(sent.slice(1).map((s) => s.body)).toEqual([
      { name: 'SeasonSearch', seriesId: 7, seasonNumber: 2 },
      { name: 'SeasonSearch', seriesId: 7, seasonNumber: 17 },
    ]);
  });

  it('requests only the chosen seasons of a new series', async () => {
    const sent = stubServices(() => []);
    await arr().downloadSeasons({ tmdbId: 1, title: 'Frieren', seasons: [2] });
    expect(sent).toEqual([
      { method: 'POST', path: 'request', body: { mediaType: 'tv', mediaId: 1, seasons: [2], is4k: false } },
    ]);
  });

  it('lists every season of a long series', async () => {
    const numbers = Array.from({ length: 23 }, (_, i) => i);
    stubServices((path) =>
      path.includes('/season/')
        ? { episodes: [{ episodeNumber: 1, seasonNumber: Number(path.split('/').pop()) }] }
        : { seasons: numbers.map((seasonNumber) => ({ seasonNumber })) }
    );
    const detail = await seerr().getMediaDetail('tv', 1);
    expect(detail?.episodes.map((e) => e.season)).toEqual(numbers.slice(1));
  });

  it('knows whether Seerr counts seasons like Sonarr', async () => {
    stubServices(() => ({ tv: 'tvdb', anime: 'tmdb' }));
    expect(await seerr().hasSonarrSeasons()).toBe(false);
    stubServices(() => ({ tv: 'tvdb', anime: 'tvdb' }));
    expect(await seerr().hasSonarrSeasons()).toBe(true);
  });
});
