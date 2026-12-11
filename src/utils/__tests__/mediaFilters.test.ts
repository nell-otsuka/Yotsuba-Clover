import { describe, expect, it } from 'vitest';
import {
  extractTopGenres,
  filterAndSortLibrary,
  getHeroSlides,
  getLibraryItems,
  getRelatedMedia,
} from '../mediaFilters';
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
});
