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
  it.each<[string, Partial<Release>]>([
    ['720p', { resolution: 720 }],
    ['4K', { resolution: 2160 }],
    ['an unknown quality', { resolution: null }],
    ['only a dub', { audio: 'dubbed' }],
    ['foreign subtitles in the picture', { subtitles: 'other', burnedIn: true }],
    ['too few seeders', { seeders: 2 }],
    ['more than the free space', { sizeGB: 99 }],
  ])('never chooses %s by itself, but still lists it', (_, change) => {
    const { releases, choiceIds } = rank([change]);
    expect(releases).toHaveLength(1);
    expect(choiceIds).toEqual([]);
  });

  it('prefers English subtitles, but takes a release without them when nothing else exists', () => {
    const other = { id: 'other', subtitles: 'other', seeders: 500 } as const;
    expect(rank([other, { id: 'english' }]).choiceIds[0]).toBe('english');
    const alone = rank([other]);
    expect(alone.choiceIds[0]).toBe('other');
    expect(alone.releases[0].problems).toContain('noSubtitles');
  });

  it('does not ask for subtitles when the original language is English', () => {
    const { releases } = rank([{ subtitles: 'unknown' }], { inOwnLanguage: true });
    expect(releases[0].problems).toEqual([]);
  });

  it('prefers a whole season over single episodes, then the most seeders', () => {
    const { releases } = rank([
      { id: 'episode', episodes: [1], seeders: 900 },
      { id: 'bluray', seeders: 40 },
      { id: 'web', source: 'Web', seeders: 600 },
    ]);
    expect(releases.map((r) => r.id)).toEqual(['web', 'bluray', 'episode']);
  });

  it('goes by the quality the admin chose', () => {
    const releases = [{ id: 'small', resolution: 720 }, { id: 'usual' }] as const;
    expect(rank([...releases], { quality: 720 }).choiceIds[0]).toBe('small');
    expect(rank([...releases]).choiceIds[0]).toBe('usual');
  });

  it('picks the most seeded release that fits on disk', () => {
    const { releases, choiceIds } = rank(
      [
        { id: 'remux', sizeGB: 71, seeders: 64 },
        { id: 'reward', sizeGB: 29, seeders: 29 },
        { id: 'psa', sizeGB: 5.7, seeders: 898 },
      ],
      { freeGB: 49, inOwnLanguage: true }
    );
    expect(releases.map((r) => r.id)).toEqual(['psa', 'remux', 'reward']);
    expect(choiceIds).toEqual(['psa', 'reward']);
  });

  it('breaks seeder ties with Blu-ray over web, TV, DVD, then unknown source', () => {
    const { releases } = rank([
      { id: 'unknown', source: null, seeders: 50, sizeGB: 10 },
      { id: 'dvd', source: 'DVD', seeders: 50, sizeGB: 10 },
      { id: 'tv', source: 'TV', seeders: 50, sizeGB: 10 },
      { id: 'web', source: 'Web', seeders: 50, sizeGB: 10 },
      { id: 'bigBluray', source: 'Blu-ray', seeders: 50, sizeGB: 20 },
      { id: 'smallBluray', source: 'Blu-ray', seeders: 50, sizeGB: 10 },
    ]);
    expect(releases.map((r) => r.id)).toEqual(['smallBluray', 'bigBluray', 'web', 'tv', 'dvd', 'unknown']);
  });

  it('counts only the chosen season of a collection', () => {
    const [release] = rank([{ sizeGB: 120, seasons: [1, 2] }]).releases;
    expect(release.needsGB).toBe(60);
    expect(release.problems).toEqual(['moreThanSeason']);
  });

  it('chooses a release that fits on the disk', () => {
    const { choiceIds } = rank(
      [
        { id: 'big', sizeGB: 40, seeders: 90 },
        { id: 'small', sizeGB: 5 },
      ],
      { freeGB: 20 }
    );
    expect(choiceIds).toEqual(['small']);
  });

  it('names the releases that only lack free space', () => {
    const { needSpaceIds } = rank(
      [
        { id: 'big', sizeGB: 40, seeders: 90 },
        { id: 'bigAndDubbed', sizeGB: 40, audio: 'dubbed' },
        { id: 'small', sizeGB: 5 },
      ],
      { freeGB: 20 }
    );
    expect(needSpaceIds).toEqual(['big']);
  });
});
