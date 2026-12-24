import { describe, expect, it } from 'vitest';
import { isEditableElement, resolveRouteItem } from '../utils/routes';
import { createDownload, createItem } from '../utils/__tests__/fixtures';

describe('resolveRouteItem', () => {
  it('prefers hydrated openedExternalItem over a bare download-* placeholder for Discover downloads', () => {
    const hydratedDiscover = createItem({
      id: 'tmdb-tv-42',
      tmdbId: 42,
      format: 'anime-series',
      libraryStatus: 'discover',
      overview: 'Rich TMDB overview',
      genres: ['Fantasy'],
      episodes: [
        {
          number: 1,
          season: 1,
          title: 'Journey',
          overview: 'Ep overview',
          durationMin: 24,
          airDate: '2026-01-01',
          still: '',
          downloaded: false,
          watched: false,
        },
      ],
    });
    const activeDownload = createDownload({ tmdbId: 42, format: 'anime-series' });
    const barePlaceholder = createItem({
      id: 'download-anime-series-42',
      tmdbId: 42,
      format: 'anime-series',
      libraryStatus: 'discover',
      overview: '',
      genres: [],
      episodes: undefined,
      downloads: [activeDownload],
    });

    const resolved = resolveRouteItem({
      routeKind: 'title',
      routeItemId: 'tmdb-tv-42',
      items: [],
      allVisibleItems: [barePlaceholder],
      downloads: [activeDownload],
      openedExternalItem: hydratedDiscover,
      pinnedTitle: null,
    });

    expect(resolved?.id).toBe('tmdb-tv-42');
    expect(resolved?.overview).toBe('Rich TMDB overview');
    expect(resolved?.episodes).toHaveLength(1);
    expect(resolved?.downloads).toEqual([activeDownload]);
  });

  it('prefers the imported library item over openedExternalItem once Jellyfin indexes it', () => {
    const hydratedDiscover = createItem({
      id: 'tmdb-tv-42',
      tmdbId: 42,
      format: 'anime-series',
      libraryStatus: 'discover',
    });
    const libraryItem = createItem({
      id: 'jf-42',
      jellyfinId: '42',
      tmdbId: 42,
      format: 'anime-series',
      libraryStatus: 'ready',
    });

    const resolved = resolveRouteItem({
      routeKind: 'title',
      routeItemId: 'tmdb-tv-42',
      items: [libraryItem],
      allVisibleItems: [libraryItem],
      downloads: [],
      openedExternalItem: hydratedDiscover,
      pinnedTitle: null,
    });

    expect(resolved).toBe(libraryItem);
  });

  it('falls back to the download-* placeholder when there is no openedExternalItem', () => {
    const activeDownload = createDownload({ tmdbId: 99, format: 'anime-series' });
    const placeholder = createItem({
      id: 'download-anime-series-99',
      tmdbId: 99,
      format: 'anime-series',
      libraryStatus: 'discover',
      downloads: [activeDownload],
    });

    const resolved = resolveRouteItem({
      routeKind: 'title',
      routeItemId: 'download-anime-series-99',
      items: [],
      allVisibleItems: [placeholder],
      downloads: [activeDownload],
      openedExternalItem: null,
      pinnedTitle: null,
    });

    expect(resolved).toBe(placeholder);
  });
});

describe('isEditableElement', () => {
  it('detects form inputs and contentEditable elements', () => {
    expect(isEditableElement(null)).toBe(false);
    expect(isEditableElement({ tagName: 'DIV' } as Element)).toBe(false);
    expect(isEditableElement({ tagName: 'BUTTON' } as Element)).toBe(false);
    expect(isEditableElement({ tagName: 'INPUT' } as Element)).toBe(true);
    expect(isEditableElement({ tagName: 'textarea' } as Element)).toBe(true);
    expect(isEditableElement({ tagName: 'SELECT' } as Element)).toBe(true);
    expect(
      isEditableElement({ tagName: 'DIV', isContentEditable: true } as unknown as Element)
    ).toBe(true);
    expect(
      isEditableElement({
        tagName: 'DIV',
        getAttribute: (name: string) => (name === 'contenteditable' ? 'true' : null),
      } as unknown as Element)
    ).toBe(true);
    expect(
      isEditableElement({
        tagName: 'DIV',
        getAttribute: (name: string) => (name === 'contenteditable' ? 'false' : null),
      } as unknown as Element)
    ).toBe(false);
  });
});
