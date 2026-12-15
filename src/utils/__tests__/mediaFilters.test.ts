import { describe, expect, it } from 'vitest';
import {
  extractTopGenres,
  filterAndSortLibrary,
  filterDiscoverItems,
  getComingSoon,
  getContinueWatching,
  getHeroSlides,
  getLibraryItems,
  getRelatedMedia,
} from '../mediaFilters';
import { ScheduleEvent } from '../../types';
import { createDownload, createItem } from './fixtures';

const installed = createItem({ tmdbId: 1, title: 'B', rating: 7 });
const saved = createItem({ tmdbId: 2, title: 'A', rating: 9, libraryStatus: 'saved', genres: ['Drama'] });
const unknown = createItem({ tmdbId: 3, title: 'C', libraryStatus: 'discover' });
const downloading = createItem({ ...unknown, tmdbId: 4, downloads: [createDownload({ tmdbId: 4 })] });
const all = [saved, installed, unknown, downloading];

describe('media filtering utilities', () => {
  it('keeps only titles that are in the library or downloading', () => {
    expect(getLibraryItems(all)).toEqual([saved, installed, downloading]);
  });

  it('filters Discover titles by library status', () => {
    expect(filterDiscoverItems(all, 'all')).toEqual(all);
    expect(filterDiscoverItems(all, 'not-in-library')).toEqual([unknown, downloading]);
    expect(filterDiscoverItems(all, 'in-library')).toEqual([saved, installed]);
  });

  it('filters by Installed and Not Installed', () => {
    expect(filterAndSortLibrary(all, 'ready', 'All', 'rating')).toEqual([installed]);
    expect(filterAndSortLibrary(all, 'saved', 'All', 'title')).toEqual([saved]);
  });

  it('puts downloads first, then installed titles', () => {
    const sorted = filterAndSortLibrary(getLibraryItems(all), 'all', 'All', 'recent');
    expect(sorted).toEqual([downloading, installed, saved]);
  });

  it('lists genres starting with All', () => {
    expect(extractTopGenres(all)).toEqual(['All', 'Drama', 'Fantasy']);
  });

  it('leaves titles without a picture out of the banner', () => {
    expect(getHeroSlides([installed, createItem({ tmdbId: 5, backdrop: '' })], [])).toEqual([installed]);
  });

  it('returns related titles excluding the item itself', () => {
    const related = getRelatedMedia(installed, all, 2);
    expect(related).toHaveLength(2);
    expect(related).not.toContain(installed);
  });

  it('keeps Continue Watching strictly within the current collection', () => {
    const watching = createItem({ tmdbId: 10, category: 'anime', resumeMinutes: 14 });
    expect(getContinueWatching([installed, watching, saved])).toEqual([watching]);
    expect(getContinueWatching([installed, saved])).toEqual([]);
  });

  it('lists Continue Watching by last played, newest first', () => {
    const older = createItem({ tmdbId: 11, resumeMinutes: 3, lastPlayedAt: '2026-12-01T00:00:00Z' });
    const newer = createItem({ tmdbId: 12, resumeMinutes: 3, lastPlayedAt: '2026-12-05T00:00:00Z' });
    const unknown = createItem({ tmdbId: 13, resumeMinutes: 3 });
    expect(getContinueWatching([unknown, older, newer])).toEqual([newer, older, unknown]);
  });

  it('keeps Coming Soon strictly within the current collection', () => {
    const events: ScheduleEvent[] = [
      {
        id: 'e1',
        mediaId: 'm1',
        title: 'Anime Ep',
        category: 'anime',
        subtitle: 'S1 E2',
        airDate: '2026-12-20T00:00:00Z',
        countdown: 'In 2d',
        poster: '',
        monitored: true,
        source: 'sonarr',
      },
      {
        id: 'e2',
        mediaId: 'm2',
        title: 'Movie Release',
        category: 'movies',
        subtitle: 'Cinema',
        airDate: '2026-12-22T00:00:00Z',
        countdown: 'In 4d',
        poster: '',
        monitored: true,
        source: 'radarr',
      },
    ];
    expect(getComingSoon(events, 'anime').map((e) => e.id)).toEqual(['e1']);
    expect(getComingSoon(events, 'tv')).toEqual([]);
  });
});
