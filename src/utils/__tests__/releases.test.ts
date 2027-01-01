import { describe, expect, it } from 'vitest';
import {
  describeLanguage,
  describeQuality,
  formatInstalledSize,
  formatUploadDate,
  getInstalledSizeGB,
  getReleaseActionLabel,
  holdsEpisode,
  listProblems,
} from '../releases';
import { createItem, createRelease } from './fixtures';

const season = createRelease({ id: 'season' });
const episode = createRelease({ id: 'episode', episodes: [3] });
const foreign = createRelease({ id: 'foreign', subtitles: 'other', resolution: 2160 });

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

describe('release texts', () => {
  it('names the quality', () => {
    expect(describeQuality(foreign)).toBe('4K');
    expect(describeQuality(createRelease({ resolution: null }))).toBe('Unknown Quality');
  });

  it('leaves subtitles out when the original language is English', () => {
    expect(describeLanguage(season, true, 'English')).toEqual(['Original Audio', 'English Subtitles']);
    expect(describeLanguage(season, false, 'English')).toEqual(['Original Audio']);
  });

  it('does not repeat as a problem what the row says already', () => {
    expect(listProblems(['quality', 'noSubtitles', 'fewSeeders'], 1, 'English')).toEqual(['No English Subtitles', 'Few Seeders']);
    expect(listProblems(['unconfirmed'], 0, 'English')).toEqual(['Special Not Certain']);
    expect(listProblems(['unconfirmed'], 0, 'English', { 0: { from: -40, to: 1, numbers: { 42: 1 } } })).toEqual([
      'Episode Not Certain',
    ]);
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
    expect(formatInstalledSize(3.8)).toBe('3.8 GB Installed');
    expect(formatInstalledSize(14.2)).toBe('14.2 GB Installed');
    expect(formatInstalledSize(null)).toBe('Installed');
    expect(formatInstalledSize(0)).toBe('Installed');
  });

  it('derives Download vs Replace row action labels', () => {
    expect(getReleaseActionLabel(false, false)).toBe('Download');
    expect(getReleaseActionLabel(false, true)).toBe('Replace');
    expect(getReleaseActionLabel(true, false)).toBe('Downloading');
    expect(getReleaseActionLabel(true, true)).toBe('Replacing');
  });
});
