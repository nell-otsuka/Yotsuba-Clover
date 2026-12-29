import { describe, expect, it } from 'vitest';
import { findScheduleMediaItem, mergeSchedule, splitSubtitle } from '../schedule';
import { createItem } from './fixtures';

it('reads the episode out of a release', () => {
  expect(splitSubtitle('S2 E1 The Bell')).toEqual({ code: 'S2 Episode 1', name: 'The Bell' });
  expect(splitSubtitle('S2 E1 The Bell', true).code).toBe('S2 Ep 1');
  expect(splitSubtitle('S0 E4 The Mountain')).toEqual({ code: 'Special 4', name: 'The Mountain' });
  expect(splitSubtitle('E12')).toEqual({ code: 'Episode 12', name: '' });
  expect(splitSubtitle('In Cinemas')).toEqual({ code: '', name: 'In Cinemas' });
});

describe('findScheduleMediaItem', () => {
  it('matches items by exact id', () => {
    const item = createItem({ id: 'tmdb-tv-42', tmdbId: 42, format: 'tv' });
    expect(findScheduleMediaItem([item], 'tmdb-tv-42')).toBe(item);
  });

  it('matches Jellyfin-installed items by parsed TMDB id and media type', () => {
    const show = createItem({ id: 'jf-show-1', tmdbId: 99, format: 'anime-series' });
    const movie = createItem({ id: 'jf-movie-1', tmdbId: 99, format: 'movie' });
    expect(findScheduleMediaItem([show, movie], 'tmdb-tv-99')).toBe(show);
    expect(findScheduleMediaItem([show, movie], 'tmdb-movie-99')).toBe(movie);
  });

  it('returns undefined when media type does not match or id is not found', () => {
    const movie = createItem({ id: 'jf-movie-1', tmdbId: 99, format: 'movie' });
    expect(findScheduleMediaItem([movie], 'tmdb-tv-99')).toBeUndefined();
    expect(findScheduleMediaItem([movie], 'unknown-id')).toBeUndefined();
  });
});

describe('mergeSchedule', () => {
  const event = (mediaId: string, monitored: boolean) => ({
    id: mediaId,
    mediaId,
    title: mediaId,
    category: 'anime' as const,
    subtitle: 'S2 E1 The Second Bell',
    source: 'sonarr',
    airDate: '2026-12-28T15:00:00Z',
    poster: '',
    monitored,
  });
  const upcoming = [{ label: 'S2·E1 - The Second Bell', airDate: '2026-12-26' }];

  it('adds library titles that Sonarr and Radarr do not know, in order', () => {
    const known = createItem({ id: 'jf-1', tmdbId: 1, format: 'anime-series', upcoming });
    const saved = createItem({ id: 'tmdb-tv-2', tmdbId: 2, format: 'anime-series', upcoming });
    const merged = mergeSchedule([event('tmdb-tv-1', false)], [known, saved]);
    expect(merged.map((e) => e.mediaId)).toEqual(['tmdb-tv-2', 'tmdb-tv-1']);
  });

  it('shows the special of a title in the library', () => {
    const special = { label: 'S0 E4 The Mountain', airDate: '2026-12-31' };
    const saved = createItem({ id: 'tmdb-tv-3', tmdbId: 3, format: 'anime-series', upcoming: [special] });
    const fromSonarr = { ...event('tmdb-tv-3', false), subtitle: special.label };
    expect(mergeSchedule([], [saved])[0].subtitle).toBe(special.label);
    expect(mergeSchedule([fromSonarr], [saved]).map((e) => e.subtitle)).toEqual([special.label]);
  });

  it('leaves out what nobody asked for and nobody has', () => {
    const merged = mergeSchedule([event('tmdb-tv-8', false), event('tmdb-tv-9', true)], []);
    expect(merged.map((e) => e.mediaId)).toEqual(['tmdb-tv-9']);
  });
});
