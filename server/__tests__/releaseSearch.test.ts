import { describe, expect, it, vi } from 'vitest';
import { ArrTitles } from '../services/downloads/arrTitles.js';
import { ProwlarrClient } from '../services/downloads/prowlarrClient.js';
import { buildQueries, ReleaseSearch } from '../services/downloads/releaseSearch.js';
import { holdsSeason, Release } from '../services/downloads/releaseReader.js';
import { createEpisodes, createInfo, createRelease } from './helpers/downloads.js';

describe('ReleaseSearch', () => {
  it('registers onSeriesAdded even when prowlarr.getIndexers rejects', async () => {
    const onSeriesAdded = vi.fn();
    const prowlarr = {
      getIndexers: vi.fn(async () => {
        throw new Error('Prowlarr unreachable');
      }),
    } as unknown as ProwlarrClient;
    const titles = {
      getSubtitleLanguage: () => 'en',
      describe: vi.fn(async () => createInfo({ arrId: 77, added: true })),
    } as unknown as ArrTitles;

    const searcher = new ReleaseSearch(prowlarr, titles, onSeriesAdded);
    await expect(
      searcher.search({ tmdbId: 123, format: 'tv', title: 'Show' }, 1)
    ).rejects.toThrow('Prowlarr unreachable');
    expect(onSeriesAdded).toHaveBeenCalledWith(77);
  });

  it('does not vacuously mark indexers as failed when buildQueries returns empty', async () => {
    const prowlarr = {
      getIndexers: vi.fn(async () => [{ id: 1, name: 'Nyaa' }]),
      search: vi.fn(async () => []),
      hasFailedSince: vi.fn(async () => false),
    } as unknown as ProwlarrClient;
    const titles = {
      getSubtitleLanguage: () => 'en',
      describe: vi.fn(async () => createInfo({ searchNames: ['   '], names: [] })),
    } as unknown as ArrTitles;

    const searcher = new ReleaseSearch(prowlarr, titles, vi.fn());
    const result = await searcher.search({ tmdbId: 123, format: 'tv', title: '   ' }, 1);
    expect(result.sites).toEqual([{ name: 'Nyaa', state: 'done' }]);
  });

  it('searches again after the subtitle language changed', async () => {
    let language = 'en';
    const prowlarr = {
      getIndexers: async () => [{ id: 1, name: 'Nyaa' }],
      search: async () => [],
      hasFailedSince: async () => false,
    } as unknown as ProwlarrClient;
    const describe = vi.fn(async () => createInfo());
    const titles = { getSubtitleLanguage: () => language, describe } as unknown as ArrTitles;

    const searcher = new ReleaseSearch(prowlarr, titles, vi.fn());
    const search = () => searcher.search({ tmdbId: 123, format: 'tv', title: 'Show' }, 1);
    await search();
    await search();
    expect(describe).toHaveBeenCalledTimes(1);
    language = 'fr';
    await search();
    expect(describe).toHaveBeenCalledTimes(2);
  });
});

describe('holdsSeason', () => {
  const info = createInfo({ episodes: createEpisodes([3, 2, 4]) });
  const holdsAll = (change: Partial<Release>) => holdsSeason(createRelease(change), 'all', info);

  it('only takes a release for all seasons when its name lists every one', () => {
    expect(holdsAll({ seasons: [1, 2, 3] })).toBe(true);
    expect(holdsAll({ seasons: [1, 2] })).toBe(false);
    expect(holdsAll({ seasons: [1] })).toBe(false);
    expect(holdsAll({ seasons: [1, 2, 3], confirmed: false })).toBe(false);
    expect(holdsAll({ seasons: [1, 2, 3], episodes: [1] })).toBe(false);
  });

  it('does not wait for a season that has not aired', () => {
    const upcoming = createEpisodes([3, 2, 4]).map((e) =>
      e.seasonNumber === 3 ? { ...e, airDateUtc: '2999-01-01T00:00:00Z' } : e
    );
    const release = createRelease({ seasons: [1, 2] });
    expect(holdsSeason(release, 'all', { ...info, episodes: upcoming })).toBe(true);
  });
});

describe('buildQueries', () => {
  it('falls back to cleaned non-Latin searchNames[0] and never emits "undefined <year>"', () => {
    const info = createInfo({
      source: 'radarr',
      year: 2024,
      searchNames: ['千と千尋の神隠し'],
      names: [],
      episodes: [],
    });
    const queries = buildQueries(info, null);
    expect(queries).toEqual(['千と千尋の神隠し', '千と千尋の神隠し 2024']);
    expect(queries.some((q) => q.includes('undefined'))).toBe(false);
  });

  it('handles empty searchNames without emitting "undefined <year>"', () => {
    const info = createInfo({
      source: 'radarr',
      year: 2024,
      searchNames: [],
      names: [],
      episodes: [],
    });
    expect(buildQueries(info, null)).toEqual([]);
  });
});
