import { describe, expect, it } from 'vitest';
import {
  formatAirDate,
  formatCountdown,
  formatDurationMinutes,
  formatEpisodeCode,
  formatHeroBadge,
  formatReleaseDate,
  formatResumeCta,
  formatTime,
  localTodayIso,
} from '../format';
import { MediaItem } from '../../types';

describe('formatAirDate', () => {
  it('shows episodes on the day they air for the viewer', () => {
    const episode = { source: 'sonarr', airDate: '2026-12-10T23:30:00Z' };
    expect(formatAirDate(episode, 'UTC')).toBe('Dec 10, 2026');
    expect(formatAirDate(episode, 'Asia/Tokyo')).toBe('Dec 11, 2026');
  });

  it('keeps the release day of movies in every time zone', () => {
    const movie = { source: 'radarr', airDate: '2026-12-10T00:00:00Z' };
    expect(formatAirDate(movie, 'America/New_York')).toBe('Dec 10, 2026');
  });

  it('returns an empty string for invalid air dates', () => {
    expect(formatAirDate({ source: 'sonarr', airDate: 'not-a-date' }, 'UTC')).toBe('');
    expect(formatAirDate({ source: 'radarr', airDate: '' }, 'UTC')).toBe('');
  });
});

describe('formatCountdown', () => {
  const now = new Date(2026, 11, 24, 12);
  const inHours = (hours: number) => ({
    source: 'sonarr',
    airDate: new Date(now.getTime() + hours * 3_600_000).toISOString(),
  });
  const onDay = (airDate: string) => ({ source: 'library', airDate });

  it('counts hours and days when the clock time is known', () => {
    expect(formatCountdown(inHours(5), now)).toBe('In 5h');
    expect(formatCountdown(inHours(52), now)).toBe('In 2d 4h');
    expect(formatCountdown(inHours(10 * 24 + 5), now)).toBe('In 10 days');
    expect(formatCountdown(inHours(-1), now)).toBe('Aired');
  });

  it('counts whole days when only the day is known', () => {
    expect(formatCountdown(onDay('2026-12-24'), now)).toBe('Today');
    expect(formatCountdown(onDay('2026-12-25'), now)).toBe('Tomorrow');
    expect(formatCountdown(onDay('2026-12-27'), now)).toBe('In 3 days');
    expect(formatCountdown(onDay('2027-04-02'), now)).toBe('In 3 months');
    expect(formatCountdown(onDay(''), now)).toBe('Soon');
  });
});

describe('localTodayIso', () => {
  it('formats the local calendar day with zero padding', () => {
    expect(localTodayIso(new Date(2026, 0, 5, 23, 59, 0))).toBe('2026-01-05');
    expect(localTodayIso(new Date(2026, 11, 23, 0, 1, 0))).toBe('2026-12-23');
  });
});

describe('format utilities', () => {
  it('formats seconds into MM:SS and HH:MM:SS cleanly', () => {
    expect(formatTime(0)).toBe('00:00');
    expect(formatTime(674)).toBe('11:14');
    expect(formatTime(3661)).toBe('1:01:01');
    expect(formatTime(-5)).toBe('00:00');
    expect(formatTime(Number.NaN)).toBe('00:00');
    expect(formatTime(Number.POSITIVE_INFINITY)).toBe('00:00');
  });

  it('formats single-season and multi-season episode badges', () => {
    expect(formatEpisodeCode(3, 1, false)).toBe('EP 3');
    expect(formatEpisodeCode(4, 2, true)).toBe('S2·E4');
  });

  it('formats durations across minutes, hours, and days', () => {
    expect(formatDurationMinutes(0)).toBe('');
    expect(formatDurationMinutes(-10)).toBe('');
    expect(formatDurationMinutes(undefined)).toBe('');
    expect(formatDurationMinutes(45)).toBe('45m');
    expect(formatDurationMinutes(59)).toBe('59m');
    expect(formatDurationMinutes(60)).toBe('1h');
    expect(formatDurationMinutes(61)).toBe('1h 1m');
    expect(formatDurationMinutes(93)).toBe('1h 33m');
    expect(formatDurationMinutes(1440)).toBe('1d');
    expect(formatDurationMinutes(1560)).toBe('1d 2h');
  });

  it('formats movie resume CTA with hours when 60m or more', () => {
    const movie = { resumeMinutes: 93 } as MediaItem;
    expect(formatResumeCta(movie, false)).toBe('Resume (1h 33m)');
    expect(formatResumeCta({ resumeMinutes: 45 } as MediaItem, false)).toBe('Resume (45m)');
  });

  it('shows the time on the series resume CTA too', () => {
    const series = { resumeEpisode: 3, resumeMinutes: 14 } as MediaItem;
    expect(formatResumeCta(series, false)).toBe('Resume Episode 3 (14m)');
    expect(formatResumeCta({ ...series, resumeSeason: 2 }, true)).toBe('Resume S2·E3 (14m)');
    expect(formatResumeCta({ ...series, resumeSeason: 0 }, true)).toBe('Resume S0·E3 (14m)');
    expect(formatResumeCta({ resumeEpisode: 3 } as MediaItem, false)).toBe('Watch Episode 3');
    expect(formatResumeCta({} as MediaItem, false)).toBe('Watch Now');
  });

  it('formats hero category labels accurately', () => {
    expect(formatHeroBadge('anime-series')).toBe('ANIME SERIES');
    expect(formatHeroBadge('anime-movie')).toBe('ANIME MOVIE');
    expect(formatHeroBadge('movie')).toBe('MOVIE');
    expect(formatHeroBadge('tv')).toBe('TV SERIES');
  });

  it('formats full ISO release dates and falls back to year when missing', () => {
    expect(formatReleaseDate('2027-12-15', '2027')).toBe('Dec 15, 2027');
    expect(formatReleaseDate('2026-01-01T00:00:00Z', '2026')).toBe('Jan 1, 2026');
    expect(formatReleaseDate('', '2025')).toBe('2025');
    expect(formatReleaseDate(undefined, '2024')).toBe('2024');
    expect(formatReleaseDate('', '')).toBe('');
  });
});
