import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ArrClient } from '../services/arrClient.js';
import { pickUpcoming } from '../utils/upcoming.js';
import { isSeerrItemAnime } from '../services/seerrClient.js';
import { extractXmlApiKey, extractYamlApiKey, ServiceKeyLoader } from '../services/serviceKeyLoader.js';

describe('homeserver arr helpers', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('extracts API keys from Sonarr/Radarr XML and Bazarr YAML', () => {
    expect(extractXmlApiKey('<Config><ApiKey>abc123xyz</ApiKey></Config>')).toBe('abc123xyz');
    expect(extractYamlApiKey('auth:\n  apikey: baz_987654\n  type: none')).toBe('baz_987654');
  });

  it('classifies Japanese animation as anime while leaving western animation as movies/tv', () => {
    expect(isSeerrItemAnime({ genreIds: [16, 18], originalLanguage: 'ja' })).toBe(true);
    expect(isSeerrItemAnime({ genreIds: [16, 35], originalLanguage: 'en', originCountry: ['US'] })).toBe(
      false
    );
  });

  beforeEach(() => void vi.useFakeTimers({ toFake: ['Date'], now: Date.parse('2026-12-24') }));
  afterEach(() => void vi.useRealTimers());

  it('keeps the next three weeks and otherwise only the next release', () => {
    const now = Date.parse('2026-12-24T12:00:00Z');
    const dates = (...list: string[]) =>
      pickUpcoming(list.map((airDate) => ({ airDate })), now).map((r) => r.airDate);
    expect(dates('2027-01-01', '2026-12-28', '2027-04-02')).toEqual(['2026-12-28', '2027-01-01']);
    expect(dates('2027-04-09', '2027-04-02')).toEqual(['2027-04-02']);
    expect(dates()).toEqual([]);

    const special = { label: 'S0 E4 The Mountain', airDate: '2026-12-31' };
    const season = { label: 'S2 E1', airDate: '2027-04-02' };
    expect(pickUpcoming([season, special], now)).toEqual([special, season]);
  });

  it('reads the posters of seasons, and asks again after a failure', async () => {
    const keys = { getKeys: () => ({ sonarr: 'sk' }) } as unknown as ServiceKeyLoader;
    const client = new ArrClient({ sonarr: 'http://sonarr', radarr: '', prowlarr: '' }, keys);
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('down', { status: 503 }))
    );
    expect(await client.getSeasonPosters(500)).toEqual(new Map());

    const images = [{ coverType: 'poster', remoteUrl: 'https://art.test/2.jpg' }];
    const seasons = [{ seasonNumber: 1 }, { seasonNumber: 2, images }];
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json([{ tmdbId: 500, seasons }]))
    );
    expect(await client.getSeasonPosters(500)).toEqual(new Map([[2, 'https://art.test/2.jpg']]));
    expect(await client.getSeasonPosters(501)).toEqual(new Map());
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('rejects getCalendar when all configured services fail and returns partial data when one fails', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const keys = { getKeys: () => ({ sonarr: 'sk', radarr: 'rk', prowlarr: 'pk' }) } as unknown as ServiceKeyLoader;
    const client = new ArrClient(
      { sonarr: 'http://sonarr', radarr: 'http://radarr', prowlarr: 'http://prowlarr' },
      keys
    );

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('down', { status: 503 }))
    );
    await expect(client.getCalendar()).rejects.toThrow();

    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.startsWith('http://sonarr')) return new Response('down', { status: 503 });
        return Response.json([
          {
            id: 1,
            tmdbId: 500,
            title: 'Released Movie',
            digitalRelease: '2026-12-30T00:00:00Z',
            monitored: true,
          },
          {
            id: 2,
            tmdbId: 501,
            title: 'TBA Movie',
            monitored: true,
          },
          {
            id: 4,
            tmdbId: 502,
            title: 'Installed Movie',
            digitalRelease: '2026-12-30T00:00:00Z',
            hasFile: true,
            monitored: true,
          },
          {
            id: 5,
            tmdbId: 503,
            title: 'Already Released Movie',
            digitalRelease: '2026-11-30T00:00:00Z',
            monitored: true,
          },
          {
            id: 3,
            tmdbId: 0,
            title: 'Missing TMDB',
            digitalRelease: '2026-12-30T00:00:00Z',
            monitored: true,
          },
        ]);
      })
    );

    const { events, isComplete } = await client.getCalendar();
    expect(isComplete).toBe(false);
    expect(warn).toHaveBeenCalled();
    expect(events.map((e) => e.tmdbId)).toEqual([500]);
  });

  it('skips Sonarr calendar entries with missing tmdbId or missing airDateUtc', async () => {
    const keys = { getKeys: () => ({ sonarr: 'sk', radarr: '', prowlarr: '' }) } as unknown as ServiceKeyLoader;
    const client = new ArrClient(
      { sonarr: 'http://sonarr', radarr: 'http://radarr', prowlarr: 'http://prowlarr' },
      keys
    );

    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json([
          {
            id: 1,
            seriesId: 99,
            seasonNumber: 1,
            episodeNumber: 1,
            airDateUtc: '2026-12-30T00:00:00Z',
            monitored: true,
            series: { title: 'No TMDB' },
          },
          {
            id: 2,
            seriesId: 99,
            seasonNumber: 1,
            episodeNumber: 2,
            monitored: true,
            series: { tmdbId: 777, title: 'No Air Date' },
          },
          {
            id: 3,
            seriesId: 99,
            seasonNumber: 1,
            episodeNumber: 3,
            airDateUtc: '2026-12-31T00:00:00Z',
            monitored: true,
            series: { tmdbId: 777, title: 'Valid Show' },
          },
        ])
      )
    );

    const { events } = await client.getCalendar();
    expect(events).toHaveLength(1);
    expect(events[0].mediaId).toBe('tmdb-tv-777');
  });

  it('keeps specials, also when Sonarr does not monitor them', async () => {
    const keys = { getKeys: () => ({ sonarr: 'sk' }) } as unknown as ServiceKeyLoader;
    const client = new ArrClient({ sonarr: 'http://sonarr', radarr: '', prowlarr: '' }, keys);
    const special = {
      id: 1, seasonNumber: 0, episodeNumber: 4, title: 'The Mountain', monitored: false,
      airDateUtc: '2026-12-31T12:30:00Z', series: { tmdbId: 777, title: 'Harbor' },
    };
    vi.stubGlobal('fetch', vi.fn(async () => Response.json([special])));
    const { events } = await client.getCalendar();
    expect(events.map((e) => e.subtitle)).toEqual(['S0 E4 The Mountain']);
  });

  it('sorts combined Sonarr and Radarr calendar events chronologically by airDate ascending', async () => {
    const keys = {
      getKeys: () => ({ sonarr: '', radarr: '', prowlarr: '' }),
      ensureKeys: vi.fn(async () => ({ sonarr: 'sk', radarr: 'rk', prowlarr: 'pk' })),
    } as unknown as ServiceKeyLoader;
    const client = new ArrClient(
      { sonarr: 'http://sonarr', radarr: 'http://radarr', prowlarr: 'http://prowlarr' },
      keys
    );

    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.startsWith('http://sonarr')) {
          return Response.json([
            {
              id: 10,
              seriesId: 1,
              seasonNumber: 1,
              episodeNumber: 5,
              airDateUtc: '2026-12-30T15:00:00Z',
              monitored: true,
              series: { tmdbId: 100, title: 'Later Show' },
            },
            {
              id: 11,
              seriesId: 2,
              seasonNumber: 1,
              episodeNumber: 1,
              airDateUtc: '2026-12-28T10:00:00Z',
              monitored: true,
              series: { tmdbId: 101, title: 'Earliest Show' },
            },
          ]);
        }
        return Response.json([
          {
            id: 20,
            tmdbId: 200,
            title: 'Middle Movie',
            digitalRelease: '2026-12-29T12:00:00Z',
            monitored: true,
          },
          {
            id: 21,
            tmdbId: 201,
            title: 'Tz Earlier Movie',
            digitalRelease: '2026-12-29T14:00:00+05:00',
            monitored: true,
          },
        ]);
      })
    );

    const { events } = await client.getCalendar();
    expect(keys.ensureKeys).toHaveBeenCalledTimes(1);
    expect(events.map((e) => e.id)).toEqual([
      'sonarr-ep-11',
      'radarr-mv-21',
      'radarr-mv-20',
      'sonarr-ep-10',
    ]);
  });

  it('awaits keyLoader.ensureKeys() in syncProwlarrIndexers when cached key is missing', async () => {
    const keys = {
      getKeys: () => ({ sonarr: '', radarr: '', prowlarr: '' }),
      ensureKeys: vi.fn(async () => ({ sonarr: '', radarr: '', prowlarr: 'pk-loaded' })),
    } as unknown as ServiceKeyLoader;
    const fetchMock = vi.fn(async () => Response.json({}));
    vi.stubGlobal('fetch', fetchMock);

    const client = new ArrClient(
      { sonarr: 'http://sonarr', radarr: 'http://radarr', prowlarr: 'http://prowlarr' },
      keys
    );
    await client.syncProwlarrIndexers();
    expect(keys.ensureKeys).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(
      'http://prowlarr/api/v1/command',
      expect.objectContaining({
        headers: expect.objectContaining({ 'X-Api-Key': 'pk-loaded' }),
      })
    );
  });
});
