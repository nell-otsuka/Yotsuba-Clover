import { afterEach, describe, expect, it, vi } from 'vitest';
import { EpisodeItem } from '../../types';
import {
  countSeasons,
  describeInstalled,
  findNextSeason,
  findNextUp,
  findNextInOrder,
  getAdjacentEpisodes,
  groupEpisodesBySeason,
  groupForDisplay,
  isMissing,
  listOutSpecials,
  listAiredEpisodes,
  listAnnounced,
  orderByRelease,
  pickDefaultSeason,
  listMissing,
  listDeletableSeasons,
} from '../seasons';
import { toSeasonItem } from '../seasonItem';
import { createItem } from './fixtures';

const mockEpisodes: EpisodeItem[] = [
  {
    season: 1,
    number: 1,
    title: 'S1E1',
    overview: '',
    durationMin: 24,
    airDate: '',
    still: '',
    downloaded: true,
    watched: true,
  },
  {
    season: 1,
    number: 2,
    title: 'S1E2',
    overview: '',
    durationMin: 24,
    airDate: '',
    still: '',
    downloaded: true,
    watched: false,
  },
  {
    season: 2,
    number: 1,
    title: 'S2E1',
    overview: '',
    durationMin: 24,
    airDate: '',
    still: '',
    downloaded: true,
    watched: false,
  },
  {
    season: 3,
    number: 1,
    title: 'S3E1',
    overview: '',
    durationMin: 24,
    airDate: '',
    still: '',
    downloaded: false,
    watched: false,
  },
];

describe('airing seasons', () => {
  const airing = (dates: string[], downloaded: number[] = []) =>
    groupEpisodesBySeason(
      dates.map((airDate, i) => ({
        ...mockEpisodes[3],
        number: i + 1,
        airDate,
        downloaded: downloaded.includes(i + 1),
      }))
    )[0];

  it('lists only the episodes that are out', () => {
    const aired = listAiredEpisodes(
      airing(['2026-10-01', '2026-12-13', '2026-12-20', '']),
      '2026-12-13'
    );
    expect(aired?.map((e) => e.number)).toEqual([1, 2]);
  });

  it('says nothing about a season that is out completely', () => {
    expect(listAiredEpisodes(airing(['2020-01-01', '2020-01-08']), '2026-12-13')).toBeNull();
    expect(listAiredEpisodes(airing(['', ''], [1, 2]), '2026-12-13')).toBeNull();
  });

  it('lists what is neither installed nor downloading', () => {
    const group = airing(['2026-10-01', '2026-10-08', '2026-10-15', '2027-01-01'], [1]);
    const aired = listAiredEpisodes(group, '2026-12-13')!;
    expect(listMissing(aired, () => false)).toEqual([2, 3]);
    expect(listMissing(aired, (n) => n === 2)).toEqual([3]);
    const done = airing(['2026-10-01', '2026-10-08', '2027-01-01'], [1, 2]);
    expect(listMissing(listAiredEpisodes(done, '2026-12-13')!, () => false)).toEqual([]);
  });
});

describe('listAnnounced', () => {
  const ep = (season: number, number: number, airDate = '', patch = {}) => ({
    ...mockEpisodes[3],
    season,
    number,
    airDate,
    ...patch,
  });
  const announced = (episodes: EpisodeItem[], releaseStatus = 'Releasing') =>
    [...listAnnounced({ episodes, releaseStatus })].map((e) => `${e.season}x${e.number}`);

  it('lists what has no date after the last known episode', () => {
    const first = ep(1, 1, '2024-01-01');
    expect(announced([first, ep(2, 1), ep(2, 2)])).toEqual(['2x1', '2x2']);
    expect(announced([first, ep(1, 2), ep(1, 3, '2024-01-15')])).toEqual([]);
    expect(announced([first, ep(2, 1, '', { downloaded: true }), ep(2, 2)])).toEqual(['2x2']);
    expect(announced([first, ep(0, 1)])).toEqual([]);
    expect(announced([first, ep(2, 1)], 'Finished')).toEqual([]);
  });

  it('only trusts missing dates of a title without any when it is not out', () => {
    expect(announced([ep(1, 1), ep(1, 2)])).toEqual([]);
    expect(announced([ep(1, 1), ep(1, 2)], 'Upcoming')).toEqual(['1x1', '1x2']);
  });
});

describe('season utilities', () => {
  it('groups episodes by season with accurate installed counts', () => {
    const groups = groupEpisodesBySeason(mockEpisodes);
    expect(groups).toHaveLength(3);
    expect(groups[0]).toMatchObject({ seasonNum: 1, total: 2, downloadedCount: 2, allReady: true });
    expect(groups[2]).toMatchObject({
      seasonNum: 3,
      total: 1,
      downloadedCount: 0,
      allReady: false,
    });
  });

  it('takes the year of a season from its first episode', () => {
    const [season] = groupEpisodesBySeason([
      { ...mockEpisodes[0], airDate: '2024-01-05' },
      { ...mockEpisodes[1], airDate: '2023-12-29' },
    ]);
    expect(season.year).toBe('2023');
  });

  it('finds the next season to download', () => {
    const groups = groupEpisodesBySeason(mockEpisodes);
    expect(findNextSeason(groups)).toBe(3);
    expect(findNextSeason(groups, [3])).toBeUndefined();
  });

  it('goes from season to season, and stops where something is missing', () => {
    const atEndOfS1 = getAdjacentEpisodes(mockEpisodes, 1, 2);
    expect(atEndOfS1.prev?.title).toBe('S1E1');
    expect(atEndOfS1.next?.title).toBe('S2E1');

    const today = '2026-12-13';
    const [first, second] = mockEpisodes;
    const at = (airDate: string, later = true) =>
      getAdjacentEpisodes(
        [
          { ...first, watched: true },
          { ...second, downloaded: false, airDate },
          ...(later ? [{ ...second, number: 3, title: 'S1E3' }] : []),
        ],
        1,
        1,
        today
      );
    expect(at('2026-01-01')).toMatchObject({
      next: null,
      missing: { number: 2 },
      afterMissing: { number: 3 },
    });
    // Not out yet, so nothing is missing
    expect(at('2027-01-01', false)).toMatchObject({ next: null, missing: null });
    expect(at('', false)).toMatchObject({ next: null, missing: null });
  });

  it('passes over what was seen without being installed', () => {
    const ep = (number: number, downloaded: boolean, watched: boolean) => ({
      ...mockEpisodes[0],
      number,
      downloaded,
      watched,
      jellyfinEpisodeId: `e${number}`,
    });
    const seen = [ep(1, true, true), ep(2, false, true), ep(3, true, false)];
    expect(getAdjacentEpisodes(seen, 1, 1)).toMatchObject({ next: { number: 3 }, missing: null });
    const unseen = [ep(1, true, true), ep(2, false, false), ep(3, true, false)];
    expect(getAdjacentEpisodes(unseen, 1, 1)).toMatchObject({ next: null, missing: { number: 2 } });
  });

  it('puts everything in the order it came out', () => {
    const ep = (season: number, number: number, airDate: string, patch = {}) => ({
      ...mockEpisodes[0],
      season,
      number,
      airDate,
      downloaded: true,
      watched: false,
      ...patch,
    });
    const codes = (list: { season?: number; number: number }[]) =>
      list.map((e) => `${e.season}x${e.number}`);
    const all = [
      ep(0, 1, '2020-03-01', { downloaded: false }),
      ep(0, 2, '2020-06-01'),
      ep(0, 3, ''),
      ep(1, 1, '2020-01-05', { watched: true }),
      ep(1, 2, '', { watched: true }),
      ep(1, 3, '2020-06-01T10:00:00Z'),
      ep(2, 1, '2021-01-05'),
      ep(3, 1, ''),
    ];
    expect(codes(orderByRelease(all))).toEqual(
      ['1x1', '1x2', '0x1', '1x3', '0x2', '0x3', '2x1', '3x1']
    );
    expect(findNextInOrder(orderByRelease(all))).toMatchObject({ season: 1, number: 3 });
    expect(findNextInOrder(orderByRelease(all.map((e) => ({ ...e, watched: true }))))).toBeUndefined();

    const around = (season: number, number: number) =>
      getAdjacentEpisodes(all, season, number, '2022-01-01', true);
    // The special that is not installed is passed over
    expect(around(1, 2)).toMatchObject({ next: { season: 1, number: 3 }, missing: null });
    expect(around(1, 3).next).toMatchObject({ season: 0, number: 2 });
    expect(around(0, 3)).toMatchObject({ prev: { number: 2 }, next: { season: 2, number: 1 } });
  });

  it('opens a started season when everything installed was seen', () => {
    const ep = (season: number, number: number, downloaded: boolean, watched: boolean) => ({
      ...mockEpisodes[0],
      season,
      number,
      downloaded,
      watched,
    });
    const open = (...episodes: ReturnType<typeof ep>[]) =>
      pickDefaultSeason(groupEpisodesBySeason(episodes));
    expect(open(ep(1, 1, true, true), ep(2, 1, false, true), ep(2, 2, false, false))).toBe(2);
    expect(open(ep(1, 1, true, true), ep(2, 1, false, false))).toBe(1);
    expect(open(ep(1, 1, false, true), ep(2, 1, false, false))).toBe(2);
    expect(open(ep(1, 1, true, false), ep(2, 1, false, true), ep(2, 2, false, false))).toBe(1);
  });

  it('plays a file with several episodes only once', () => {
    const [first, second] = mockEpisodes;
    const shared = [first, second].map((e) => ({ ...e, jellyfinEpisodeId: 'one-file' }));
    const third = { ...second, number: 3, jellyfinEpisodeId: 'other' };
    expect(getAdjacentEpisodes([...shared, third], 1, 1).next?.number).toBe(3);
  });

  it('finds the next unwatched episode', () => {
    const [first, second] = mockEpisodes;
    const list = [first, { ...second, watched: true }, { ...second, number: 3, watched: false }];
    expect(findNextUp(list, 1, 1)?.number).toBe(3);
    expect(findNextUp([first, { ...second, watched: true }], 1, 1)).toBeNull();
  });

  it('sorts downloaded episodes by season and number before finding adjacent ones', () => {
    const unsorted = [mockEpisodes[2], mockEpisodes[0], mockEpisodes[1]];
    const atStartOfS2 = getAdjacentEpisodes(unsorted, 2, 1);
    expect(atStartOfS2.prev?.title).toBe('S1E2');
    expect(atStartOfS2.next).toBeNull();
    const atStartOfS1 = getAdjacentEpisodes(unsorted, 1, 1);
    expect(atStartOfS1.prev).toBeNull();
    expect(atStartOfS1.next?.title).toBe('S1E2');
  });

  it('keeps specials apart, after the seasons', () => {
    const withSpecials: EpisodeItem[] = [
      {
        season: 0,
        number: 1,
        title: 'OVA',
        overview: '',
        durationMin: 24,
        airDate: '',
        still: '',
        downloaded: true,
        watched: false,
      },
      ...mockEpisodes.slice(0, 1),
    ];
    const groups = groupEpisodesBySeason(withSpecials);
    expect(groups.map((g) => g.seasonNum)).toEqual([1, 0]);
    expect(getAdjacentEpisodes(withSpecials, 0, 1).next).toBeNull();
  });
});

describe('what is installed of a series', () => {
  const ep = (season: number, number: number, airDate: string, downloaded: boolean) => ({
    season,
    number,
    airDate,
    downloaded,
    title: '',
    overview: '',
    durationMin: 24,
    still: '',
    watched: false,
  });
  const today = '2026-06-10';
  const groups = groupEpisodesBySeason(
    [
      ep(0, 1, '2024-01-01', true),
      ep(1, 1, '2025-01-01', true),
      ep(1, 2, '2025-01-08', false),
      ep(2, 1, '2026-06-01', true),
      ep(2, 2, '2026-07-01', false),
      ep(3, 1, '2027-01-01', false),
    ],
    today
  );

  it('says Installed only when the whole season is there', () => {
    expect(groups.map(describeInstalled)).toEqual([
      ', 1 / 2 Installed',
      ', 1 / 2 Installed',
      '',
      ', Installed',
    ]);
  });

  it('lets a season go on its own while another one stays', () => {
    const seasons = (...eps: EpisodeItem[]) =>
      listDeletableSeasons(groupEpisodesBySeason(eps, today)).map((g) => g.seasonNum);
    const [s1, s2, missing] = [ep(1, 1, '', true), ep(2, 1, '', true), ep(2, 1, '', false)];
    const special = ep(0, 1, '', true);
    expect(seasons(s1, s2)).toEqual([1, 2]);
    expect(seasons(s1, missing)).toEqual([]);
    expect(seasons(s1, special)).toEqual([0]);
    expect(seasons(special)).toEqual([]);
  });

  it('never proposes specials as the next season', () => {
    const specials = groupEpisodesBySeason([ep(0, 1, '2024-01-01', false)], today);
    expect(findNextSeason(specials)).toBeUndefined();
  });

  it('lists specials without a date as out', () => {
    const [group] = groupEpisodesBySeason(
      [ep(0, 1, '', false), ep(0, 2, '2024-01-01', false), ep(0, 3, '2026-07-01', false)],
      today
    );
    expect(listOutSpecials(group, today).map((e) => e.number)).toEqual([1, 2]);
  });

  it('leaves out specials and announced seasons', () => {
    expect(countSeasons(groups, today)).toEqual({ out: 2, installed: 2 });
  });
});

describe('in-season recaps', () => {
  const today = '2026-06-10';
  const makeEp = (patch: Partial<EpisodeItem> & Pick<EpisodeItem, 'season' | 'number'>): EpisodeItem => ({
    title: `Ep ${patch.number}`,
    overview: '',
    durationMin: 24,
    airDate: '2026-01-01',
    still: '',
    downloaded: true,
    watched: false,
    ...patch,
  });

  it('places recaps into displaySeason ordered as Ep 5 -> Ep 5.5 -> Ep 6, afterEpisode 0 first, and offsets joined runs', () => {
    const episodes = [
      makeEp({ season: 1, number: 1 }),
      makeEp({ season: 1, number: 5 }),
      makeEp({ season: 1, number: 6 }),
      makeEp({
        season: 0,
        number: 1,
        title: 'Mid-season Recap',
        specialKind: 'recap',
        displaySeason: 1,
        afterEpisode: 5,
      }),
      makeEp({
        season: 0,
        number: 2,
        title: 'Prologue Recap',
        specialKind: 'recap',
        displaySeason: 1,
        afterEpisode: 0,
      }),
      makeEp({
        season: 0,
        number: 3,
        title: 'OVA',
        specialKind: 'ova',
      }),
    ];
    const groups = groupForDisplay({ episodes });
    expect(groups.map((g) => g.seasonNum)).toEqual([1, 0]);
    expect(groups[0].episodes.map((e) => `${e.season}x${e.number}`)).toEqual([
      '0x2',
      '1x1',
      '1x5',
      '0x1',
      '1x6',
    ]);
    expect(groups[1].episodes.map((e) => `${e.season}x${e.number}`)).toEqual(['0x3']);

    const joinedEpisodes = [
      makeEp({ season: 1, number: 13 }),
      makeEp({ season: 2, number: 5 }),
      makeEp({ season: 2, number: 6 }),
      makeEp({
        season: 0,
        number: 1,
        specialKind: 'recap',
        displaySeason: 2,
        afterEpisode: 5,
      }),
      makeEp({
        season: 0,
        number: 2,
        specialKind: 'recap',
        displaySeason: 2,
        afterEpisode: 0,
      }),
    ];
    const [joinedGroup] = groupForDisplay({
      episodes: joinedEpisodes,
      joined: { 1: { from: 1, to: 13 }, 2: { from: 14, to: 24 } },
    });
    expect(joinedGroup.episodes.map((e) => `${e.season}x${e.number}`)).toEqual([
      '1x13',
      '0x2',
      '2x5',
      '0x1',
      '2x6',
    ]);
  });

  it('never marks a complete season incomplete or blocks nextMissing for an uninstalled in-season recap', () => {
    const episodes = [
      makeEp({ season: 1, number: 5, watched: true }),
      makeEp({
        season: 0,
        number: 1,
        specialKind: 'recap',
        displaySeason: 1,
        afterEpisode: 5,
        downloaded: false,
      }),
      makeEp({ season: 1, number: 6, watched: false }),
    ];
    expect(isMissing(episodes[1], today)).toBe(false);
    const [group] = groupForDisplay({ episodes });
    expect(group).toMatchObject({
      seasonNum: 1,
      total: 3,
      downloadedCount: 2,
      allReady: true,
      partial: false,
    });
    expect(describeInstalled(group)).toBe(', Installed');
    expect(findNextSeason([group])).toBeUndefined();

    const seasonItem = toSeasonItem(createItem({ episodes, seasonsCount: 1 }), group, today);
    expect(seasonItem.nextMissing).toBeUndefined();
    expect(seasonItem.resumeSeason).toBe(1);
    expect(seasonItem.resumeEpisode).toBe(6);

    const withMissingRegular = [
      episodes[0],
      episodes[1],
      makeEp({ season: 1, number: 6, downloaded: false, watched: false }),
    ];
    const [missingGroup] = groupForDisplay({ episodes: withMissingRegular });
    expect(missingGroup.allReady).toBe(false);
    const missingItem = toSeasonItem(
      createItem({ episodes: withMissingRegular, seasonsCount: 1 }),
      missingGroup,
      today
    );
    expect(missingItem.nextMissing).toEqual({ season: 1, episode: 6 });
  });

  it('includes in-season recaps in navigation and skips them when skipRecaps is true', () => {
    const episodes = [
      makeEp({ season: 1, number: 5, jellyfinEpisodeId: 'ep-5', watched: true }),
      makeEp({
        season: 0,
        number: 1,
        jellyfinEpisodeId: 'recap-1',
        specialKind: 'recap',
        displaySeason: 1,
        afterEpisode: 5,
        downloaded: true,
        watched: false,
      }),
      makeEp({ season: 1, number: 6, jellyfinEpisodeId: 'ep-6', watched: false }),
    ];

    expect(getAdjacentEpisodes(episodes, 1, 5, today, false, false).next).toMatchObject({
      season: 0,
      number: 1,
    });
    expect(getAdjacentEpisodes(episodes, 1, 5, today, false, true).next).toMatchObject({
      season: 1,
      number: 6,
    });
    expect(getAdjacentEpisodes(episodes, 0, 1, today, false, true)).toMatchObject({
      prev: { season: 1, number: 5 },
      next: { season: 1, number: 6 },
    });

    // The player shows it on the way, but a series never goes on at a recap
    expect(findNextUp(episodes, 1, 5)).toMatchObject({ season: 1, number: 6 });

    const uninstalledRecap = episodes.map((e) =>
      e.specialKind === 'recap' ? { ...e, downloaded: false } : e
    );
    expect(getAdjacentEpisodes(uninstalledRecap, 1, 5, today, false, false)).toMatchObject({
      next: { season: 1, number: 6 },
      missing: null,
    });
  });
});

describe('what is out', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  it.each([
    ['Pacific/Auckland', '2026-12-04T20:00:00Z', true],
    ['America/Los_Angeles', '2026-12-05T03:00:00Z', false],
  ])('goes by the day it is here, in %s', (zone, now, isOut) => {
    vi.stubEnv('TZ', zone);
    vi.useFakeTimers({ now: new Date(now) });
    const [first, second] = mockEpisodes;
    const later = { ...second, downloaded: false, watched: false, airDate: '2026-12-05' };
    expect(Boolean(getAdjacentEpisodes([first, later], 1, 1).missing)).toBe(isOut);
  });
});
