import { describe, expect, it } from 'vitest';
import { listReleases } from '../services/animeReleases.js';
import { AnimeSchedule } from '../services/animeSchedule.js';
import type { LiveScheduleEventDto } from '../services/arrClient.js';
import { facts } from './helpers/animeLibrary.js';

const NOW = Date.parse('2026-04-10T12:00:00Z');
const at = (episode: number, time: string) => ({ episode, at: time });

describe('listReleases', () => {
  it('makes one release of episodes that air together, and knows what is installed', () => {
    const airings = [
      at(1, '2026-04-09T10:00:00.000Z'), at(2, '2026-04-10T10:00:00.000Z'), at(3, '2026-04-17T10:00:00.000Z'),
      at(4, '2026-04-17T10:00:00.000Z'), at(5, '2026-04-24T10:00:00.000Z'), at(6, '2026-08-24T10:00:00.000Z'),
    ];
    expect(listReleases(facts(1, { airings }), (n) => n < 4, NOW)).toEqual([
      { label: 'E2', airDate: '2026-04-10T10:00:00.000Z', isInstalled: true },
      { label: 'E3-4', airDate: '2026-04-17T10:00:00.000Z' },
      { label: 'E5', airDate: '2026-04-24T10:00:00.000Z' },
    ]);
  });

  it('has a day without a time, and nothing without a day', () => {
    const start = (startDate: string) => listReleases(facts(1, { airings: [], startDate }), undefined, NOW);
    expect(start('2026-07-05')).toEqual([{ label: 'E1', airDate: '2026-07-05' }]);
    expect(start('2026-07')).toEqual([]);
    expect(start('2026-01-04')).toEqual([]);
  });
});

describe('AnimeSchedule', () => {
  const event = (tvdbId: number, monitored = true): LiveScheduleEventDto => ({
    id: `e${tvdbId}`, mediaId: `tmdb-tv-${tvdbId}0`, tmdbId: tvdbId * 10, arrId: 1, source: 'sonarr', title: 'Paper Fox',
    category: 'tv', subtitle: 'S1 E1', airDate: '2098-01-01T00:00:00Z', poster: '', monitored, series: { id: tvdbId, tvdbId },
  });
  const known = [1, 2, 3].map((id) => facts(id, { airings: [at(id, `2099-01-0${id}T10:00:00.000Z`)] }));
  const create = (animeSeries: 'anilist' | 'tmdb' = 'anilist') =>
    new AnimeSchedule({
      ids: { load: async () => {} },
      links: { get: () => ({ key: 'tv:50', source: 'list' }) },
      series: { isLinked: (_site, { tvdb }) => tvdb === 5 || tvdb === 6 },
      facts: { refresh: async () => {}, get: (id) => known.find((f) => f.id === id) },
      follower: { listFollowed: () => [1, 9], listWaiting: async ({ id }) => ({ isWaiting: true, entries: id === 5 ? [1, 2] : [3] }) },
      getSources: () => ({ animeSeries, animeMovies: 'tmdb' }),
    });

  it('adds what Sonarr waits for with the dates of AniList, and marks what they are instead of', async () => {
    const events = await create().adapt([event(5), event(6, false), event(7)]);
    expect(events.map(({ mediaId, isLinked, subtitle }) => [mediaId, isLinked, subtitle])).toEqual([
      ['tmdb-tv-50', true, 'S1 E1'], ['tmdb-tv-60', true, 'S1 E1'], ['tmdb-tv-70', undefined, 'S1 E1'],
      ['al-1', undefined, 'E1'], ['al-2', undefined, 'E2'],
    ]);
    expect(events[3]).toMatchObject({ title: 'Name 1', category: 'anime', source: 'anilist', tmdbId: 50, airDate: '2099-01-01T10:00:00.000Z' });
  });

  it('changes nothing while anime series are from TMDB', async () => {
    const events = [event(5)];
    expect(await create('tmdb').adapt(events)).toBe(events);
  });
});
