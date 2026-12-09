import { describe, expect, it } from 'vitest';
import { INITIAL_MEDIA } from '../../data/mockData';
import {
  extractTopGenres,
  filterAndSortLibrary,
  getLibraryItems,
  getRelatedMedia,
} from '../mediaFilters';

describe('media filtering utilities', () => {
  it('excludes un-added discover items from library views', () => {
    const lib = getLibraryItems(INITIAL_MEDIA);
    expect(lib.every((m) => m.libraryStatus !== 'discover')).toBe(true);
  });

  it('filters by Installed vs Not Installed cleanly', () => {
    const lib = getLibraryItems(INITIAL_MEDIA);
    const installed = filterAndSortLibrary(lib, 'ready', 'All', 'rating');
    const notInstalled = filterAndSortLibrary(lib, 'saved', 'All', 'title');
    expect(installed.every((m) => m.libraryStatus === 'ready')).toBe(true);
    expect(notInstalled.every((m) => m.libraryStatus === 'saved')).toBe(true);
  });

  it('extracts sorted top genres starting with All', () => {
    const genres = extractTopGenres(INITIAL_MEDIA);
    expect(genres[0]).toBe('All');
    expect(genres.length).toBeGreaterThan(3);
  });

  it('returns related titles excluding the item itself', () => {
    const first = INITIAL_MEDIA[0];
    const rel = getRelatedMedia(first, INITIAL_MEDIA, 4);
    expect(rel).toHaveLength(4);
    expect(rel.every((r) => r.id !== first.id)).toBe(true);
  });
});
