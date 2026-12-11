import { describe, expect, it } from 'vitest';
import { explainNothing } from '../services/downloads/downloadReasons.js';
import { Release } from '../services/downloads/releaseReader.js';
import { explainChoice, rankReleases, RankingContext } from '../services/downloads/releaseRanking.js';
import { createEpisodes, createRelease } from './helpers/downloads.js';

const context: RankingContext = {
  season: 1,
  episodes: createEpisodes([10, 10]),
  originalEnglish: false,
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
    const { releases, recommendedId } = rank([change]);
    expect(releases).toHaveLength(1);
    expect(recommendedId).toBeNull();
  });

  it('prefers English subtitles, but takes a release without them when nothing else exists', () => {
    const other = { id: 'other', subtitles: 'other', seeders: 500, score: 100 } as const;
    expect(rank([other, { id: 'english' }]).recommendedId).toBe('english');
    const alone = rank([other]);
    expect(alone.recommendedId).toBe('other');
    expect(alone.releases[0].problems).toContain('noEnglishSubtitles');
  });

  it('does not ask for subtitles when the original language is English', () => {
    const { releases } = rank([{ subtitles: 'unknown' }], { originalEnglish: true });
    expect(releases[0].problems).toEqual([]);
  });

  it('prefers a whole season over single episodes, and Blu-ray over web', () => {
    const { releases } = rank([
      { id: 'episode', episodes: [1], seeders: 900 },
      { id: 'web', source: 'Web', seeders: 900 },
      { id: 'bluray' },
    ]);
    expect(releases.map((r) => r.id)).toEqual(['bluray', 'web', 'episode']);
  });

  it('follows the scores of the quality profile and avoids unwanted groups', () => {
    const { releases } = rank([
      { id: 'unwanted', score: -10_000 },
      { id: 'plain' },
      { id: 'liked', score: 50, source: 'Web' },
    ]);
    expect(releases.map((r) => r.id)).toEqual(['liked', 'plain', 'unwanted']);
  });

  it('counts only the chosen season of a collection', () => {
    const [release] = rank([{ sizeGB: 120, seasons: [1, 2] }]).releases;
    expect(release.needsGB).toBe(60);
    expect(release.problems).toEqual(['moreThanSeason']);
  });

  it('says when a better release did not fit on the disk', () => {
    const { recommendedId, skipped } = rank([
      { id: 'big', sizeGB: 40 },
      { id: 'small', sizeGB: 5, source: 'Web' },
    ], { freeGB: 20 });
    expect(recommendedId).toBe('small');
    expect(skipped).toBe('A better version needs 40 GB, 20 GB is free.');
  });

  it('explains the choice', () => {
    const [release] = rank([{ subtitles: 'other', seeders: 1 }]).releases;
    expect(explainChoice(release, false)).toBe(
      '1080p, Blu-ray, original audio, no English subtitles, 1 seeder'
    );
  });
});

describe('explainNothing', () => {
  const sites = [
    { name: 'Nyaa', state: 'done' as const },
    { name: 'YTS', state: 'failed' as const },
  ];

  it('counts why nothing fits and names the sites that failed', () => {
    const { releases } = rank([{ resolution: 720 }, { resolution: 720 }, { sizeGB: 300 }]);
    expect(explainNothing({ sites, releases, refusals: [] })).toBe(
      '3 releases were found, but none fits: 2 not 1080p, 1 too big for the disk. YTS did not answer.'
    );
  });

  it('says when nothing exists at all', () => {
    expect(explainNothing({ sites: sites.slice(0, 1), releases: [], refusals: [] })).toBe(
      'No release was found.'
    );
  });
});
