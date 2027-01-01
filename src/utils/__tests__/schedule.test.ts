import { describe, expect, it } from 'vitest';
import { findScheduleMediaItem, mergeSchedule, splitSubtitle, titleOfEvent } from '../schedule';
import { createItem } from './fixtures';

it('reads the episode out of a release', () => {
  expect(splitSubtitle('S2 E1 The Bell')).toEqual({ code: 'S2 Episode 1', name: 'The Bell' });
  expect(splitSubtitle('S2 E1 The Bell', true).code).toBe('S2 Ep 1');
  expect(splitSubtitle('S0 E4 The Mountain')).toEqual({ code: 'Special 4', name: 'The Mountain' });
  expect(splitSubtitle('E3-4').code).toBe('Episodes 3-4');
  expect(splitSubtitle('E3-4', true).code).toBe('Eps 3-4');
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
    const joined = { 0: { from: -40, to: 1, numbers: { 42: 1 } } };
    const card = createItem({
      id: 'al-3',
      entryId: 3,
      tmdbId: 3,
      format: 'anime-series',
      joined,
      upcoming: [
        { label: 'S0 E42 Part One', airDate: '2026-12-31' },
        { label: 'S0 E4 Extra', airDate: '2026-12-31' },
      ],
    });
    expect(mergeSchedule([], [card]).map((e) => e.subtitle)).toEqual(['E1 Part One', 'S0 E4 Extra']);
  });

  it('takes the dates of AniList for anime, and those of Sonarr for the same show as a TV show', () => {
    const sonarr = { ...event('tmdb-tv-1', true), tmdbId: 1, isLinked: true };
    const anilist = { ...event('al-7', true), tmdbId: 1, source: 'anilist', subtitle: 'E1' };
    const card = createItem({ id: 'al-7', entryId: 7, tmdbId: 1, format: 'anime-series', upcoming: [{ label: 'E1', airDate: '2026-12-27T10:00:00Z', isInstalled: true }] });
    const rest = createItem({ id: 'jf-1', tmdbId: 1, format: 'anime-series' });
    const show = createItem({ id: 'jf-1', tmdbId: 1, format: 'tv' });
    const merge = (items: Parameters<typeof mergeSchedule>[1]) =>
      mergeSchedule([sonarr, anilist], items).map(({ mediaId, isInstalled }) => [mediaId, isInstalled]);
    expect(merge([])).toEqual([['al-7', undefined]]);
    expect(merge([card, rest])).toEqual([['al-7', true]]);
    expect(merge([show])).toEqual([['tmdb-tv-1', undefined]]);
  });

  it('shows what comes next of a part without a card, once', () => {
    const next = { entryId: 8, label: 'E1', airDate: '2026-12-29T10:00:00Z', title: 'Paper Fox 2', poster: 'p8' };
    const card = createItem({ id: 'al-7', entryId: 7, tmdbId: 1, format: 'anime-series', category: 'anime', partsUpcoming: [next] });
    const followed = { ...event('al-8', true), tmdbId: 1, source: 'anilist' };
    const merged = mergeSchedule([followed], [card]);
    expect(merged).toMatchObject([{ mediaId: 'al-8', title: 'Paper Fox 2', poster: 'p8', subtitle: 'E1', tmdbId: 1 }]);
    expect(titleOfEvent(merged[0], undefined)).toMatchObject({ entryId: 8, tmdbId: 1, format: 'anime-series' });
  });

  it('leaves out what nobody asked for and nobody has', () => {
    const merged = mergeSchedule([event('tmdb-tv-8', false), event('tmdb-tv-9', true)], []);
    expect(merged.map((e) => e.mediaId)).toEqual(['tmdb-tv-9']);
  });
});
