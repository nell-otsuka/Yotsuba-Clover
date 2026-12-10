import { describe, expect, it } from 'vitest';
import {
  formatAirDate,
  clampDownloadPct,
  formatEpisodeCode,
  formatHeroBadge,
  formatTime,
} from '../format';

describe('formatAirDate', () => {
  it('shows episodes on the day they air for the viewer', () => {
    const episode = { source: 'sonarr', airDate: '2026-12-10T23:30:00Z' };
    expect(formatAirDate(episode, 'UTC')).toBe('Dec 10');
    expect(formatAirDate(episode, 'Asia/Tokyo')).toBe('Dec 11');
  });

  it('keeps the release day of movies in every time zone', () => {
    const movie = { source: 'radarr', airDate: '2026-12-10T00:00:00Z' };
    expect(formatAirDate(movie, 'America/New_York')).toBe('Dec 10');
  });
});

describe('format utilities', () => {
  it('formats seconds into MM:SS and HH:MM:SS cleanly', () => {
    expect(formatTime(0)).toBe('00:00');
    expect(formatTime(674)).toBe('11:14');
    expect(formatTime(3661)).toBe('1:01:01');
    expect(formatTime(-5)).toBe('00:00');
  });

  it('formats single-season and multi-season episode badges', () => {
    expect(formatEpisodeCode(3, 1, false)).toBe('EP 3');
    expect(formatEpisodeCode(4, 2, true)).toBe('S2·E4');
  });

  it('clamps active download progress safely between 0 and 99', () => {
    expect(clampDownloadPct(undefined)).toBe(0);
    expect(clampDownloadPct(58.9)).toBe(58);
    expect(clampDownloadPct(100)).toBe(99);
  });

  it('formats hero category labels accurately', () => {
    expect(formatHeroBadge('anime-series')).toBe('ANIME SERIES');
    expect(formatHeroBadge('anime-movie')).toBe('ANIME MOVIE');
    expect(formatHeroBadge('movie')).toBe('MOVIE');
    expect(formatHeroBadge('tv')).toBe('TV SERIES');
  });
});
