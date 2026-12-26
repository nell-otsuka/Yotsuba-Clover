import { describe, expect, it } from 'vitest';
import { Release } from '../services/downloads/releaseReader.js';
import { rankReleases, RankingContext } from '../services/downloads/releaseRanking.js';
import { createEpisodes, createRelease } from './helpers/downloads.js';

const context: RankingContext = {
  season: 1,
  episodes: createEpisodes([10, 10]),
  inOwnLanguage: false,
  quality: 1080,
  freeGB: 100,
  minSeeders: 3,
};
const rank = (releases: Partial<Release>[], change: Partial<RankingContext> = {}) =>
  rankReleases(releases.map(createRelease), { ...context, ...change });

describe('rankReleases', () => {
  it('prefers English subtitles, but takes a release without them when nothing else exists', () => {
    const other = { id: 'other', subtitles: 'other', seeders: 500 } as const;
    expect(rank([other, { id: 'english' }])[0].id).toBe('english');
    const alone = rank([other]);
    expect(alone[0].id).toBe('other');
    expect(alone[0].problems).toContain('noSubtitles');
  });

  it('does not ask for subtitles when the original language is English', () => {
    const releases = rank([{ subtitles: 'unknown' }], { inOwnLanguage: true });
    expect(releases[0].problems).toEqual([]);
  });

  it('prefers a whole season over single episodes, then the most seeders', () => {
    const releases = rank([
      { id: 'episode', episodes: [1], seeders: 900 },
      { id: 'bluray', seeders: 40 },
      { id: 'web', source: 'Web', seeders: 600 },
    ]);
    expect(releases.map((r) => r.id)).toEqual(['web', 'bluray', 'episode']);
  });

  it('goes by the quality the admin chose', () => {
    const releases = [{ id: 'small', resolution: 720 }, { id: 'usual' }] as const;
    expect(rank([...releases], { quality: 720 })[0].id).toBe('small');
    expect(rank([...releases])[0].id).toBe('usual');
  });

  it('breaks seeder ties with Blu-ray over web, TV, DVD, then unknown source', () => {
    const releases = rank([
      { id: 'unknown', source: null, seeders: 50, sizeGB: 10 },
      { id: 'dvd', source: 'DVD', seeders: 50, sizeGB: 10 },
      { id: 'tv', source: 'TV', seeders: 50, sizeGB: 10 },
      { id: 'web', source: 'Web', seeders: 50, sizeGB: 10 },
      { id: 'bigBluray', source: 'Blu-ray', seeders: 50, sizeGB: 20 },
      { id: 'smallBluray', source: 'Blu-ray', seeders: 50, sizeGB: 10 },
    ]);
    expect(releases.map((r) => r.id)).toEqual(['smallBluray', 'bigBluray', 'web', 'tv', 'dvd', 'unknown']);
  });

  it('says how many episodes a release holds', () => {
    const count = (change: Partial<Release>) => rank([change])[0].videoCount;
    expect(count({ seasons: [1, 2] })).toBe(20);
    expect(count({ episodes: [1, 2, 3] })).toBe(3);
    expect(count({ seasons: [0], episodes: [4], packSize: 13 })).toBe(13);
    expect(rank([{ seasons: [1, 2] }])[0].problems).toEqual(['moreThanSeason']);
  });
});
