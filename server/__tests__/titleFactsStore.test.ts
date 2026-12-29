import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { countReleased, readRating, TmdbDetailDto, usualRuntime } from '../services/seerrClient.js';
import {
  areFactsStale,
  FACTS_LONG_TTL_MS,
  FACTS_SHORT_TTL_MS,
  findNewSeason,
  findUpcoming,
  listStartDates,
  SPECIALS_VERSION,
  TitleFactsStore,
} from '../store/titleFactsStore.js';

const season = (number: number, dates: string[]) =>
  dates.map((airDate) => ({ season: number, airDate }));

describe('facts of a whole title', () => {
  it('counts every season that has started, with all of its episodes', () => {
    const episodes = [
      ...season(1, ['2024-01-01', '2024-01-08']),
      ...season(2, ['2026-01-01', '2026-12-31']),
      ...season(3, ['2027-01-01', '']),
    ];
    expect(countReleased(episodes, '2026-02-01')).toEqual({
      seasonsCount: 2,
      episodesCount: 4,
      latestSeason: { number: 2, startedAt: '2026-01-01' },
    });
    expect(countReleased(episodes, '2020-01-01')).toEqual({ seasonsCount: 3, episodesCount: 6 });
    expect(countReleased([], '2026-02-01')).toEqual({});
  });

  it('lists the start of each season, and of each part after a break', () => {
    const episodes = [
      ...season(0, ['2023-12-01']),
      ...season(2, ['2026-04-01', '2026-04-08', '']),
      ...season(1, ['2024-01-01', '2024-01-08', '2024-01-29', '2024-07-01']),
    ];
    expect(listStartDates(episodes)).toEqual(['2024-01-01', '2024-07-01', '2026-04-01']);
  });

  it('tells about a new season only to those who have the one before', () => {
    const now = Date.parse('2026-02-01');
    const facts = {
      rating: 8,
      ratingVotes: 100,
      latestSeason: { number: 3, startedAt: '2026-01-20' },
      refreshedAt: '2026-02-01',
    };
    expect(findNewSeason(facts, new Set([1, 2]), now)).toBe(3);
    expect(findNewSeason(facts, new Set([1, 2, 3]), now)).toBeUndefined();
    expect(findNewSeason(facts, new Set([1]), now)).toBeUndefined();
    expect(findNewSeason(facts, new Set([1, 2]), Date.parse('2026-06-01'))).toBeUndefined();
  });

  it('hides a rating that comes from a few votes', () => {
    expect(readRating({ voteAverage: 10, voteCount: 1 }).rating).toBe(0);
    expect(readRating({ voteAverage: 8.678, voteCount: 739 })).toEqual({
      rating: 8.7,
      ratingVotes: 739,
    });
  });

  it('takes the length of a usual episode, not of a long first one', () => {
    const lengths = [94, 45, 0, 46, 45].map((durationMin) => ({ durationMin }));
    expect(usualRuntime(lengths)).toBe(46);
    expect(usualRuntime([])).toBeUndefined();
  });

  it('checks titles that can change every day, and others once a week', () => {
    const now = Date.parse('2026-12-15T12:00:00.000Z');
    const facts = (releaseStatus: string, age: number, runtimeMin = 24) => ({
      rating: 8,
      ratingVotes: 100,
      releaseStatus,
      runtimeMin,
      upcoming: [],
      startDates: [],
      episodes: {},
      language: 'ja',
      genres: ['Drama'],
      hasSpecials: false,
      specialsVersion: SPECIALS_VERSION,
      refreshedAt: new Date(now - age).toISOString(),
    });
    expect(areFactsStale(undefined, now)).toBe(true);
    expect(areFactsStale({ ...facts('Finished', 0), upcoming: undefined }, now)).toBe(true);
    expect(areFactsStale({ ...facts('Finished', 0), language: undefined }, now)).toBe(true);
    expect(areFactsStale({ ...facts('Finished', 0), specialsVersion: undefined }, now)).toBe(true);
    expect(areFactsStale({ ...facts('Finished', 0), specialsVersion: 1 }, now)).toBe(true);
    expect(areFactsStale({ ...facts('Finished', 0), specialsVersion: 2 }, now)).toBe(true);
    expect(areFactsStale(facts('Releasing', FACTS_SHORT_TTL_MS), now)).toBe(true);
    expect(areFactsStale(facts('Finished', FACTS_SHORT_TTL_MS), now)).toBe(false);
    expect(areFactsStale(facts('Finished', FACTS_SHORT_TTL_MS, 0), now)).toBe(true);
    expect(areFactsStale(facts('Finished', FACTS_LONG_TTL_MS), now)).toBe(true);
  });
});

describe('TitleFactsStore', () => {
  let dir: string;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yotsuba-facts-'));
  });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  const title = { mediaType: 'tv' as const, tmdbId: 5 };
  const detail = (patch: Partial<TmdbDetailDto> = {}) =>
    ({
      ...title,
      rating: 8,
      ratingVotes: 50,
      seasonsCount: 3,
      episodesCount: 72,
      runtimeMin: 24,
      releaseDate: '2023-10-22',
      genres: ['Drama'],
      episodes: [],
      ...patch,
    }) as TmdbDetailDto;

  it('knows when a special comes', async () => {
    const special = {
      season: 0, number: 4, title: 'The Mountain', overview: '', durationMin: 0,
      airDate: '2999-12-31', still: '', downloaded: false as const, watched: false as const,
    };
    const store = new TitleFactsStore(dir, {
      getMediaDetail: vi.fn().mockResolvedValue(detail({ episodes: [special] })),
    });
    await store.refresh([title], 1000);
    expect(findUpcoming(store.get(title))).toEqual([
      { label: 'S0 E4 The Mountain', airDate: '2999-12-31' },
    ]);
  });

  it('loads a title once and still knows it after a restart', async () => {
    const getMediaDetail = vi.fn().mockResolvedValue(detail());
    const store = new TitleFactsStore(dir, { getMediaDetail });
    await store.refresh([title], 1000);
    await store.refresh([title], 1000);
    expect(getMediaDetail).toHaveBeenCalledTimes(1);
    expect(new TitleFactsStore(dir, { getMediaDetail }).get(title)?.episodesCount).toBe(72);
  });

  it('knows the dates that are still to come', async () => {
    const episode = (number: number, title: string, airDate: string) => ({
      season: 3,
      number,
      title,
      airDate,
    });
    const getMediaDetail = vi.fn().mockResolvedValue(
      detail({
        episodes: [
          episode(1, 'Out Already', '2020-01-01'),
          episode(2, 'Episode 2', '2999-04-02'),
          episode(3, 'The Bell', '2999-04-09'),
          episode(4, 'No Date', ''),
        ] as TmdbDetailDto['episodes'],
      })
    );
    const store = new TitleFactsStore(dir, { getMediaDetail });
    await store.refresh([title], 1000);
    expect(findUpcoming(store.get(title))).toEqual([{ label: 'S3 E2', airDate: '2999-04-02' }]);
    expect(findUpcoming(store.get(title), Date.parse('2999-04-03'))).toEqual([
      { label: 'S3 E3 The Bell', airDate: '2999-04-09' },
    ]);
    expect(findUpcoming(store.get(title), Date.parse('2999-05-01'))).toBeUndefined();
  });

  it('does not count from a title with missing seasons, and does not ask again right away', async () => {
    const getMediaDetail = vi.fn().mockResolvedValue(detail({ incomplete: true }));
    const store = new TitleFactsStore(dir, { getMediaDetail });
    await store.refresh([title], 1000);
    await store.refresh([title], 1000);
    expect(store.get(title)).toBeUndefined();
    expect(getMediaDetail).toHaveBeenCalledTimes(1);
  });

  it('classifies specials using anime movie hints when computing hasSpecials', async () => {
    const getMediaDetail = vi.fn().mockResolvedValue(
      detail({
        category: 'anime',
        episodes: [
          {
            season: 1,
            number: 1,
            title: 'Episode 1',
            overview: '',
            durationMin: 24,
            airDate: '2024-01-07',
            still: '',
            downloaded: false,
            watched: false,
          },
          {
            season: 0,
            number: 1,
            title: 'NCOP 1',
            overview: '',
            durationMin: 2,
            airDate: '2024-01-07',
            still: '',
            downloaded: false,
            watched: false,
          },
          {
            season: 0,
            number: 2,
            title: 'Harbor Movie',
            overview: '',
            durationMin: 95,
            airDate: '2024-09-01',
            still: '',
            downloaded: false,
            watched: false,
          },
        ],
      })
    );
    const store = new TitleFactsStore(dir, { getMediaDetail }, () => [
      { titles: ['Harbor Movie'], airDate: '2024-09-01' },
    ]);
    await store.refresh([title], 1000);
    expect(store.get(title)?.hasSpecials).toBe(false);
    expect(store.get(title)?.specialsVersion).toBe(SPECIALS_VERSION);
  });

  it('uses findRelatedMovies hints to filter live-action Season 0 movies from hasSpecials', async () => {
    const getMediaDetail = vi.fn().mockResolvedValue(
      detail({
        category: 'tv',
        runtimeMin: 45,
        episodes: [
          {
            season: 1,
            number: 1,
            title: 'Pilot',
            overview: '',
            durationMin: 45,
            airDate: '2020-01-01',
            still: '',
            downloaded: false,
            watched: false,
          },
          {
            season: 0,
            number: 1,
            title: 'Harbor Drama: Last Crossing',
            overview: '',
            durationMin: 0,
            airDate: '2022-05-10',
            still: '',
            downloaded: false,
            watched: false,
          },
        ],
      })
    );
    const findRelatedMovies = vi.fn().mockResolvedValue([
      {
        titles: ['Harbor Drama: Last Crossing'],
        airDate: '2022-05-10',
        matchByTitle: true,
      },
    ]);
    const store = new TitleFactsStore(dir, { getMediaDetail, findRelatedMovies });
    await store.refresh([title], 1000);
    expect(findRelatedMovies).toHaveBeenCalledTimes(1);
    expect(store.get(title)?.hasSpecials).toBe(false);
    expect(store.get(title)?.specialsVersion).toBe(SPECIALS_VERSION);
  });

  it('does not make the library wait for a slow answer', async () => {
    const store = new TitleFactsStore(dir, { getMediaDetail: () => new Promise(() => {}) });
    await store.refresh([title], 5);
    expect(store.get(title)).toBeUndefined();
  });
});

describe('TitleFactsStore after a change', () => {
  let dir: string;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yotsuba-facts-'));
  });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  const title = { mediaType: 'tv' as const, tmdbId: 5 };
  const detail = (seasonsCount: number) =>
    ({
      ...title,
      rating: 8,
      ratingVotes: 50,
      seasonsCount,
      episodesCount: 12,
      runtimeMin: 24,
      genres: ['Drama'],
      episodes: [],
    }) as unknown as TmdbDetailDto;

  it('does not keep an answer that was asked for before it was cleared', async () => {
    let answerOld = (_detail: TmdbDetailDto) => {};
    const getMediaDetail = vi
      .fn()
      .mockReturnValueOnce(new Promise((resolve) => (answerOld = resolve)))
      .mockResolvedValue(detail(2));
    const store = new TitleFactsStore(dir, { getMediaDetail });
    await store.refresh([title], 5);
    store.clear();
    await store.refresh([title], 1000);
    expect(store.get(title)?.seasonsCount).toBe(2);
    answerOld(detail(1));
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(store.get(title)?.seasonsCount).toBe(2);
  });

  it('does not remember an opened title from before it was cleared', async () => {
    const store = new TitleFactsStore(dir, { getMediaDetail: async () => detail(2) });
    const { generation } = store;
    store.clear();
    await store.refresh([title], 1000);
    store.remember(detail(1), [], generation);
    expect(store.get(title)?.seasonsCount).toBe(2);
    store.remember(detail(3));
    expect(store.get(title)?.seasonsCount).toBe(3);
  });

  it('keeps what it knows of an invalid title until the new answer is there', async () => {
    const getMediaDetail = vi.fn(async () => detail(2));
    const store = new TitleFactsStore(dir, { getMediaDetail });
    await store.refresh([title], 1000);
    store.invalidate(['tv:5', 'tv:6']);
    expect(store.get(title)?.seasonsCount).toBe(2);
    await store.refresh([title], 1000);
    expect(getMediaDetail).toHaveBeenCalledTimes(2);
  });
});
