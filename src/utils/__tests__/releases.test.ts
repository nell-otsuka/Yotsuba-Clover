import { describe, expect, it } from 'vitest';
import {
  describeContent,
  describeLanguage,
  describeMissingSpace,
  describeQuality,
  filterReleases,
  formatInstalledBadge,
  formatUploadDate,
  getInstalledSizeGB,
  getReleaseActionLabel,
  holdsEpisode,
  keepOrder,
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
  it('sorts by most seeders by default, by smallest size when selected, and preserves order while searching', () => {
    expect(ids(filterReleases(releases, NO_FILTERS))).toEqual(['episode', 'season', 'foreign']);
    expect(filterReleases(releases, NO_FILTERS, true)).toEqual(releases);
    expect(ids(filterReleases(releases, { ...NO_FILTERS, sort: 'size' }))).toEqual([
      'episode',
      'season',
      'foreign',
    ]);
  });

  it('filters by quality, subtitles and content', () => {
    expect(ids(filterReleases(releases, { ...NO_FILTERS, quality: '2160' }))).toEqual(['foreign']);
    expect(ids(filterReleases(releases, { ...NO_FILTERS, subtitles: 'english' }))).toEqual([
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

describe('keepOrder', () => {
  it('adds new releases at the end and drops those that are gone', () => {
    expect(ids(keepOrder(['foreign', 'gone', 'season'], releases))).toEqual(['foreign', 'season', 'episode']);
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
    expect(describeLanguage(season, true)).toEqual(['Original audio', 'English subtitles']);
    expect(describeLanguage(season, false)).toEqual(['Original audio']);
  });

  it('does not repeat as a problem what the row says already', () => {
    const release = createRelease({ problems: ['quality', 'noEnglishSubtitles', 'fewSeeders'] });
    expect(listProblems(release)).toEqual(['No English subtitles', 'Few seeders']);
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

    const series = createItem({ format: 'tv', libraryStatus: 'ready' });
    const seasonGroup = {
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
      ],
    };
    expect(getInstalledSizeGB(series, 1, seasonGroup)).toBeCloseTo(2.7);
    expect(getInstalledSizeGB(series, 2, undefined)).toBeNull();
    expect(
      getInstalledSizeGB(series, 1, {
        episodes: [{ ...seasonGroup.episodes[2], downloaded: false }],
      })
    ).toBeNull();
  });

  it('formats installed badge with size when available', () => {
    expect(formatInstalledBadge(3.8)).toBe('Installed · 3.8 GB');
    expect(formatInstalledBadge(14.2)).toBe('Installed · 14 GB');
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
