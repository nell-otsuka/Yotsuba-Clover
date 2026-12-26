import { describe, expect, it } from 'vitest';
import {
  describeContent,
  describeLanguage,
  describeMissingSpace,
  describeQuality,
  filterReleases,
  formatInstalledBadge,
  formatNeededSize,
  formatUploadDate,
  getInstalledSizeGB,
  getReleaseActionLabel,
  holdsEpisode,
  listProblems,
  NO_FILTERS,
} from '../releases';
import { createItem, createRelease } from './fixtures';

const season = createRelease({ id: 'season' });
const episode = createRelease({ id: 'episode', episodes: [3], needsGB: 1, seeders: 90, resolution: 720 });
const foreign = createRelease({ id: 'foreign', subtitles: 'other', needsGB: 30, resolution: 2160 });
const releases = [season, episode, foreign];
const ids = (list: { id: string }[]) => list.map((r) => r.id);

describe('describeMissingSpace', () => {
  const big = createRelease({ id: 'big', needsGB: 4 });
  const small = createRelease({ id: 'small', needsGB: 1 });

  it('says when a better release does not fit', () => {
    expect(describeMissingSpace([big, small], 'small', ['big'], 3)).toBe(
      'A better version needs 4.0 GB, 3.0 GB is free.'
    );
    expect(describeMissingSpace([big], undefined, ['big'], 3)).toBe(
      'A better version needs 4.0 GB, 3.0 GB is free.'
    );
  });

  it('stays quiet when Best choice ranks higher or everything fits', () => {
    expect(describeMissingSpace([small, big], 'small', ['big'], 3)).toBeNull();
    expect(describeMissingSpace([big, small], 'small', [], 3)).toBeNull();
    expect(describeMissingSpace([big, small], 'small', ['big'], null)).toBeNull();
  });
});

describe('formatUploadDate', () => {
  it('shows the exact date', () => {
    expect(formatUploadDate('2026-12-01T12:00:00.000Z')).toBe('Dec 1, 2026');
    expect(formatUploadDate('2026-12-01')).toBe('Dec 1, 2026');
  });

  it('returns an empty string for invalid upload dates', () => {
    expect(formatUploadDate('invalid')).toBe('');
    expect(formatUploadDate('')).toBe('');
  });
});

describe('holdsEpisode', () => {
  it('finds the episode in a single release or a whole season', () => {
    expect(holdsEpisode(episode, 3)).toBe(true);
    expect(holdsEpisode(episode, 4)).toBe(false);
    expect(holdsEpisode(season, 4)).toBe(true);
  });
});

describe('filterReleases', () => {
  it('sorts by most seeders by default, and by smallest size when selected', () => {
    expect(ids(filterReleases(releases, NO_FILTERS))).toEqual(['episode', 'season', 'foreign']);
    expect(ids(filterReleases(releases, { ...NO_FILTERS, sort: 'size' }))).toEqual([
      'episode',
      'season',
      'foreign',
    ]);
  });

  it('filters by quality, subtitles and content', () => {
    expect(ids(filterReleases(releases, { ...NO_FILTERS, quality: '2160' }))).toEqual(['foreign']);
    expect(ids(filterReleases(releases, { ...NO_FILTERS, subtitles: 'wanted' }))).toEqual([
      'episode',
      'season',
    ]);
    expect(ids(filterReleases(releases, { ...NO_FILTERS, content: 'whole' }))).toEqual([
      'season',
      'foreign',
    ]);
    expect(ids(filterReleases(releases, { ...NO_FILTERS, content: 'single' }))).toEqual(['episode']);
  });
});

describe('formatNeededSize', () => {
  it('marks the size of one season in a bigger pack as an estimate', () => {
    const pack = createRelease({ seasons: [1, 2, 3], sizeGB: 90, needsGB: 30 });
    expect(formatNeededSize(pack, 1)).toBe('~30.0 GB');
    expect(formatNeededSize({ ...pack, needsGB: 90 }, 'all')).toBe('90.0 GB');
    expect(formatNeededSize(createRelease({ seasons: [1], needsGB: 30 }), 1)).toBe('30.0 GB');
  });
});

describe('release texts', () => {
  it('names the quality', () => {
    expect(describeQuality(foreign)).toBe('4K');
    expect(describeQuality(createRelease({ resolution: null }))).toBe('Quality not known');
  });

  it('names the content', () => {
    expect(describeContent(season)).toBe('Whole season');
    expect(describeContent(episode)).toBe('Episode 3');
    expect(describeContent(createRelease({ seasons: [1, 2, 3] }))).toBe('Seasons 1-3');
    expect(describeContent(createRelease({ seasons: [] }))).toBe('');
  });

  it('leaves subtitles out when the original language is English', () => {
    expect(describeLanguage(season, true, 'English')).toEqual(['Original audio', 'English subtitles']);
    expect(describeLanguage(season, false, 'English')).toEqual(['Original audio']);
  });

  it('does not repeat as a problem what the row says already', () => {
    const release = createRelease({ problems: ['quality', 'noSubtitles', 'fewSeeders'] });
    expect(listProblems(release, 'English')).toEqual(['No English subtitles', 'Few seeders']);
  });
});

describe('installed target and release action labels', () => {
  it('computes installed size for ready movies and downloaded episodes in a season', () => {
    const readyMovie = createItem({ format: 'movie', libraryStatus: 'ready', sizeGB: 3.8 });
    const savedMovie = createItem({ format: 'movie', libraryStatus: 'saved', sizeGB: 3.8 });
    const movieNoSize = createItem({ format: 'movie', libraryStatus: 'ready' });
    expect(getInstalledSizeGB(readyMovie, null)).toBe(3.8);
    expect(getInstalledSizeGB(savedMovie, null)).toBeNull();
    expect(getInstalledSizeGB(movieNoSize, null)).toBeNull();

    const series = createItem({
      format: 'tv',
      libraryStatus: 'ready',
      episodes: [
        {
          number: 1,
          season: 1,
          title: 'Ep 1',
          overview: '',
          durationMin: 24,
          airDate: '',
          still: '',
          downloaded: true,
          watched: false,
          sizeGB: 1.2,
        },
        {
          number: 2,
          season: 1,
          title: 'Ep 2',
          overview: '',
          durationMin: 24,
          airDate: '',
          still: '',
          downloaded: true,
          watched: false,
          sizeGB: 1.5,
        },
        {
          number: 3,
          season: 1,
          title: 'Ep 3',
          overview: '',
          durationMin: 24,
          airDate: '',
          still: '',
          downloaded: false,
          watched: false,
          sizeGB: 2.0,
        },
        {
          number: 1,
          season: 2,
          title: 'Ep 1',
          overview: '',
          durationMin: 24,
          airDate: '',
          still: '',
          downloaded: true,
          watched: false,
          sizeGB: 1,
        },
      ],
    });
    expect(getInstalledSizeGB(series, 1)).toBeCloseTo(2.7);
    expect(getInstalledSizeGB(series, 'all')).toBeCloseTo(3.7);
    expect(getInstalledSizeGB(series, 3)).toBeNull();
  });

  it('formats installed badge with size when available', () => {
    expect(formatInstalledBadge(3.8)).toBe('Installed · 3.8 GB');
    expect(formatInstalledBadge(14.2)).toBe('Installed · 14.2 GB');
    expect(formatInstalledBadge(null)).toBe('Installed');
    expect(formatInstalledBadge(0)).toBe('Installed');
  });

  it('derives Download vs Replace row action labels', () => {
    expect(getReleaseActionLabel(false, false)).toBe('Download');
    expect(getReleaseActionLabel(false, true)).toBe('Replace');
    expect(getReleaseActionLabel(true, false)).toBe('Downloading');
    expect(getReleaseActionLabel(true, true)).toBe('Replacing');
  });
});
