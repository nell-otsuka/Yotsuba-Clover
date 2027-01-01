import { describe, expect, it } from 'vitest';
import { Release } from '../../types';
import {
  describeChoice,
  describeMissingSpace,
  explainNoBest,
  filterChoices,
  findBestChoice,
  formatNeededSize,
  listChoices,
} from '../releaseChoices';
import { NO_FILTERS } from '../releases';
import { createRelease } from './fixtures';

const one = (n: number, change: Partial<Release> = {}) =>
  createRelease({ id: `e${n}`, episodes: [n], videoCount: 1, sizeGB: 1, ...change });
const pack = (change: Partial<Release> = {}) =>
  createRelease({ id: 'pack', videoCount: 4, sizeGB: 8, ...change });
const list = (releases: Release[], wanted: number[] | null, change = {}) =>
  listChoices(releases, { season: 1, wanted, isEverything: false, freeGB: 100, ...change });
const show = (releases: Release[], wanted: number[]) =>
  list(releases, wanted).map(({ picks, missing }) => [
    picks.map((p) => [p.release.id, p.episodes]),
    missing,
  ]);

describe('listChoices', () => {
  it('puts single episodes of one group together', () => {
    expect(show([one(1), one(2), one(3)], [1, 2, 3])).toEqual([
      [
        [
          ['e1', [1]],
          ['e2', [2]],
          ['e3', [3]],
        ],
        [],
      ],
    ]);
  });

  it('uses as few releases as possible and says what nobody has', () => {
    const half = pack({ id: 'half', episodes: [1, 2, 3], videoCount: 3 });
    expect(show([one(1), one(4), half], [1, 2, 3, 4, 5])).toEqual([
      [
        [
          ['e4', [4]],
          ['half', [1, 2, 3]],
        ],
        [5],
      ],
    ]);
  });

  it('fills a gap with another group only when that is as good', () => {
    const other = one(3, { id: 'other', group: 'Second' });
    const [first] = list([one(1), one(2), other], [1, 2, 3]);
    expect(first.picks.map((p) => p.release.id)).toEqual(['e1', 'e2', 'other']);
    const dubbed = one(3, { id: 'dub', group: 'Second', problems: ['dubbed'] });
    expect(list([one(1), one(2), dubbed], [1, 2, 3])[0].missing).toEqual([3]);
  });

  it('takes only the missing episodes of a pack, and all of it for the whole season', () => {
    const [part] = list([pack()], [2, 3]);
    expect(part.picks[0].episodes).toEqual([2, 3]);
    expect(formatNeededSize(part)).toBe('~4 GB');
    const [all] = list([pack()], [1, 2, 3, 4], { isEverything: true });
    expect(all.picks[0].episodes).toBeNull();
    expect(formatNeededSize(all)).toBe('8 GB');
    expect(describeChoice(all, 1)).toBe('Whole Season');
    // Specials are always asked for by number
    const specials = list([pack({ seasons: [0] })], [1, 2], { season: 0, isEverything: true });
    expect(specials[0].picks[0].episodes).toEqual([1, 2]);
    const single = list([one(42, { seasons: [0] })], [42], { season: 0, isEverything: true });
    expect(describeChoice(single[0], 0)).toBe('');
    expect(describeChoice(single[0], 0, { 0: { from: -40, to: 1, numbers: { 42: 1 } } })).toBe('Episode 1');
  });

  it('leaves movies and whole series as they are', () => {
    const [movie] = list([pack({ seasons: [] })], null, { season: null });
    expect(movie.picks[0].episodes).toBeNull();
    expect(describeChoice(movie, null)).toBe('');
  });

  it('prefers specials with a certain name', () => {
    const doubtful = pack({ id: 'maybe', seasons: [0], problems: ['unconfirmed'] });
    const sure = one(1, { id: 'sure', seasons: [0], group: 'Second' });
    expect(list([doubtful, sure], [1, 2], { season: 0 }).map((c) => c.id)).toEqual([
      'sure',
      'maybe',
    ]);
  });
});

describe('findBestChoice', () => {
  it.each(['quality', 'dubbed', 'burnedIn', 'fewSeeders'] as const)('never takes %s', (problem) => {
    expect(findBestChoice(list([pack({ problems: [problem] })], [1, 2]))).toBeUndefined();
  });

  it('takes what fits on the disk and says when a better one does not', () => {
    const big = pack({ id: 'big', sizeGB: 40 });
    const choices = list([big, pack({ id: 'small' })], null, { freeGB: 20 });
    const best = findBestChoice(choices);
    expect(best?.id).toBe('small');
    expect(describeMissingSpace(choices, best)).toBe(
      'A better release needs 40 GB, 20 GB is free.'
    );
    const roomy = list([big], null);
    expect(describeMissingSpace(roomy, findBestChoice(roomy))).toBeNull();
    expect(list([big], null, { freeGB: null })[0].isTooBig).toBe(false);
  });
});

describe('explainNoBest', () => {
  const explain = (...releases: Release[]) => explainNoBest(list(releases, null));

  it('names the quality that was chosen, not always the same one', () => {
    const wrong = pack({ id: 'wrong', problems: ['quality'] });
    const rare = pack({ id: 'rare', resolution: 2160, problems: ['fewSeeders'] });
    expect(explain(wrong, rare)).toContain('No release has 4K,');
    expect(explain(wrong)).toContain('the quality from Settings');
  });

  it('says when only subtitles in the picture are in the way', () => {
    const burned = pack({ id: 'burned', problems: ['burnedIn', 'unknownSubtitles'] });
    expect(explain(burned)).toContain('subtitles in the picture');
    expect(explain({ ...burned, problems: ['burnedIn', 'fewSeeders'] })).toContain('No release has');
  });
});

describe('filterChoices', () => {
  const season = pack({ id: 'season' });
  const small = pack({ id: 'small', sizeGB: 2, seeders: 90, resolution: 720 });
  const foreign = pack({ id: 'foreign', subtitles: 'other', resolution: 2160 });
  const ids = (filters = {}) =>
    filterChoices(list([season, small, foreign], [1, 2]), { ...NO_FILTERS, ...filters }).map(
      (c) => c.id
    );

  it('sorts by seeders or size, after what has the most episodes', () => {
    expect(ids()).toEqual(['small', 'season', 'foreign']);
    expect(ids({ sort: 'size' })[0]).toBe('small');
    const popular = one(1, { seeders: 900 });
    const [first] = filterChoices(list([popular, season], [1, 2]), NO_FILTERS);
    expect(first.id).toBe('season');
  });

  it('filters by quality and subtitles', () => {
    expect(ids({ quality: '2160' })).toEqual(['foreign']);
    expect(ids({ subtitles: 'wanted' })).toEqual(['small', 'season']);
  });
});
