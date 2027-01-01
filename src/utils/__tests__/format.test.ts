import { describe, expect, it } from 'vitest';
import {
  formatAirDate,
  formatCountdown,
  formatDurationMinutes,
  formatEpisodeCode,
  formatEpisodeLabel,
  formatEpisodeName,
  formatReleaseDate,
  formatTime,
  hasSeveralSeasons,
  isEpisodeQuery,
  isSpecialSeason,
  localTodayIso,
} from '../format';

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
    // 20:00 on the 1st, which is less than eight full days away
    expect(formatCountdown(inHours(7 * 24 + 23), now)).toBe('In 8 days');
    expect(formatCountdown(inHours(7 * 24 + 8), now)).toBe('In 7 days');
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
    expect(formatEpisodeCode({}, 3)).toBe('Ep 3');
    expect(formatEpisodeCode({ seasonsCount: 2 }, 4, 2)).toBe('S2 Ep 4');
    expect(formatEpisodeName({ seasonsCount: 2 }, 4, 2)).toBe('S2 Episode 4');
    expect(formatEpisodeCode({}, 3, 0)).toBe('Special 3');
    expect(
      formatEpisodeLabel({}, { season: 0, number: 1, specialKind: 'recap', displaySeason: 1, afterEpisode: 5 })
    ).toBe('Episode 5.5');
    expect(
      formatEpisodeLabel(
        {},
        { season: 0, number: 1, specialKind: 'recap', displaySeason: 1, afterEpisode: 5 },
        true
      )
    ).toBe('Ep 5.5');
    expect(
      formatEpisodeLabel(
        { seasonsCount: 2 },
        { season: 0, number: 1, specialKind: 'recap', displaySeason: 2, afterEpisode: 5 }
      )
    ).toBe('S2 Episode 5.5');
    expect(
      formatEpisodeLabel(
        { seasonsCount: 2 },
        { season: 0, number: 1, specialKind: 'recap', displaySeason: 2, afterEpisode: 5 },
        true
      )
    ).toBe('S2 Ep 5.5');
    expect(
      formatEpisodeLabel({}, { season: 0, number: 1, specialKind: 'recap', displaySeason: 1, afterEpisode: 0 })
    ).toBe('Recap');
    expect(
      formatEpisodeLabel(
        { seasonsCount: 2 },
        { season: 0, number: 1, specialKind: 'recap', displaySeason: 2, afterEpisode: 0 }
      )
    ).toBe('S2 Recap');
    expect(
      formatEpisodeLabel(
        { seasonsCount: 1, joined: { 1: { from: 1, to: 13 }, 2: { from: 14, to: 24 } } },
        { season: 0, number: 1, specialKind: 'recap', displaySeason: 2, afterEpisode: 5 }
      )
    ).toBe('Episode 18.5');
    expect(formatEpisodeLabel({}, { season: 0, number: 2, specialKind: 'special' })).toBe(
      'Special 2'
    );
    const specialCard = { seasonsCount: 1, joined: { 0: { from: -40, to: 1, numbers: { 42: 1 } } } };
    expect(formatEpisodeLabel(specialCard, { season: 0, number: 42, place: 1 })).toBe('Episode 1');
    expect(formatEpisodeLabel(specialCard, { season: 0, number: 42, place: 1 }, true)).toBe('Ep 1');
    expect(formatEpisodeLabel({}, { season: 0, number: 42, place: 1 })).toBe('Episode 1');
    expect(formatEpisodeLabel({}, { number: 2, place: 2 })).toBe('Episode 2');
    expect(isSpecialSeason(specialCard, 0)).toBe(false);
    expect(isSpecialSeason({}, 0)).toBe(true);
    expect(hasSeveralSeasons(specialCard, 0, 42)).toBe(false);
    expect(hasSeveralSeasons(specialCard, 0, 5)).toBe(true);
  });

  it('finds an episode however its number is typed', () => {
    for (const typed of ['s2 episode 7', 'S2E7', 's2 ep 7', 's2', 'ep 7', 'episode 7']) {
      expect(isEpisodeQuery(typed, 7, 2)).toBe(true);
    }
    for (const typed of ['s1 e7', 's2 e8', 'ep 8', '2']) {
      expect(isEpisodeQuery(typed, 7, 2)).toBe(false);
    }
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

  it('formats full ISO release dates and falls back to year when missing', () => {
    expect(formatReleaseDate('2027-12-15', '2027')).toBe('Dec 15, 2027');
    expect(formatReleaseDate('2026-01-01T00:00:00Z', '2026')).toBe('Jan 1, 2026');
    expect(formatReleaseDate('', '2025')).toBe('2025');
    expect(formatReleaseDate(undefined, '2024')).toBe('2024');
    expect(formatReleaseDate('', '')).toBe('');
  });
});
