import { describe, expect, it } from 'vitest';
import { findScheduleMediaItem } from '../schedule';
import { createItem } from './fixtures';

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
