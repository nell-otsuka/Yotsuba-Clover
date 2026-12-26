import { describe, expect, it } from 'vitest';
import { FULL_HOST, readFeatures } from '../features';
import { fitItems } from '../categories';
import { DEFAULT_COLLECTIONS } from '../collections';
import { canAccessRoute, homeRoute, routeForTab } from '../routes';
import { MediaItem } from '../../types';

describe('hosts without an anime library', () => {
  const features = readFeatures({
    ...FULL_HOST,
    categories: ['movies', 'tv'],
    collections: DEFAULT_COLLECTIONS.slice(1),
  });

  it('start with the first collection they have and close the others', () => {
    expect(homeRoute(features)).toEqual(routeForTab('movies'));
    expect(canAccessRoute(routeForTab('anime'), true, features)).toBe(false);
    expect(canAccessRoute(routeForTab('tv'), true, features)).toBe(true);
  });

  it('list anime with the other movies and series', () => {
    const items = [
      { category: 'anime', format: 'anime-movie' },
      { category: 'anime', format: 'anime-series' },
    ] as MediaItem[];
    expect(fitItems(items, features.categories).map((i) => i.category)).toEqual(['movies', 'tv']);
    expect(fitItems(items, FULL_HOST.categories)).toEqual(items);
  });
});
