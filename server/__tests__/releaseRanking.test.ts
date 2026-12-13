import { describe, expect, it } from 'vitest';
import { Release } from '../services/downloads/releaseReader.js';
import { rankReleases, RankingContext } from '../services/downloads/releaseRanking.js';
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
    const { releases, choiceIds } = rank([change]);
    expect(releases).toHaveLength(1);
    expect(choiceIds).toEqual([]);
  });

  it('prefers English subtitles, but takes a release without them when nothing else exists', () => {
    const other = { id: 'other', subtitles: 'other', seeders: 500, score: 100 } as const;
    expect(rank([other, { id: 'english' }]).choiceIds[0]).toBe('english');
    const alone = rank([other]);
    expect(alone.choiceIds[0]).toBe('other');
    expect(alone.releases[0].problems).toContain('noEnglishSubtitles');
  });

  it('does not ask for subtitles when the original language is English', () => {
    const { releases } = rank([{ subtitles: 'unknown' }], { originalEnglish: true });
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

  it('puts huge files below normal ones, however many seeders they have', () => {
    // The real case: a 148 GB remux season above 2 GB web episodes
    const season = rank(
      [
        { id: 'remux', sizeGB: 148, seeders: 900 },
        { id: 'encode', sizeGB: 30, seeders: 20 },
      ],
      { freeGB: 500 }
    );
    expect(season.releases.map((r) => r.id)).toEqual(['encode', 'remux']);
    expect(season.choiceIds[0]).toBe('encode');

    const movie = rank(
      [
        { id: 'remux', sizeGB: 60, seasons: [], seeders: 900 },
        { id: 'encode', sizeGB: 12, seasons: [], seeders: 20 },
      ],
      { season: null, freeGB: 500 }
    );
    expect(movie.releases.map((r) => r.id)).toEqual(['encode', 'remux']);
  });

  it('still offers a huge file when nothing else exists', () => {
    expect(rank([{ id: 'remux', sizeGB: 148 }], { freeGB: 500 }).choiceIds[0]).toBe('remux');
  });

  it('breaks ties with the quality profile, then Blu-ray over web, and avoids unwanted groups', () => {
    const { releases } = rank([
      { id: 'unwanted', score: -10_000, seeders: 900 },
      { id: 'web', source: 'Web' },
      { id: 'plain' },
      { id: 'liked', score: 50, source: 'Web' },
    ]);
    expect(releases.map((r) => r.id)).toEqual(['liked', 'plain', 'web', 'unwanted']);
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
