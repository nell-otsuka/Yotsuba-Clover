import { createElement, isValidElement, type ReactElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PosterCard } from '../../../components/ui/PosterCard';
import { MediaItem } from '../../../types';
import { createItem } from '../../../utils/__tests__/fixtures';

const hookState = vi.hoisted(() => ({
  slots: [] as unknown[],
  index: 0,
  reset() {
    this.slots = [];
    this.index = 0;
  },
}));

vi.mock('react', async () => {
  const actual = await vi.importActual<typeof import('react')>('react');
  return {
    ...actual,
    useState: (init: unknown) => {
      const idx = hookState.index++;
      if (!(idx in hookState.slots)) {
        hookState.slots[idx] = typeof init === 'function' ? (init as () => unknown)() : init;
      }
      const setState = (next: unknown) => {
        hookState.slots[idx] =
          typeof next === 'function'
            ? (next as (prev: unknown) => unknown)(hookState.slots[idx])
            : next;
      };
      return [hookState.slots[idx], setState];
    },
    useRef: (init: unknown) => {
      const idx = hookState.index++;
      if (!(idx in hookState.slots)) {
        hookState.slots[idx] = { current: init };
      }
      return hookState.slots[idx];
    },
    useMemo: (factory: () => unknown) => factory(),
    useEffect: () => {},
  };
});

vi.mock('../../../hooks/useFeatures', async () => {
  const { FULL_HOST, readFeatures } = await import('../../../utils/features');
  return { useFeatures: () => readFeatures(FULL_HOST) };
});

import { DiscoverView } from '../DiscoverView';

function collectElements(node: ReactNode, out: ReactElement[] = []): ReactElement[] {
  if (Array.isArray(node)) {
    for (const child of node) collectElements(child, out);
    return out;
  }
  if (!isValidElement(node)) return out;
  out.push(node);
  const props = node.props as { children?: ReactNode; trailing?: ReactNode };
  if (props.trailing) collectElements(props.trailing, out);
  if (props.children) collectElements(props.children, out);
  return out;
}

afterEach(() => {
  hookState.reset();
});

const baseQuery = {
  tab: 'anime' as const,
  genre: 'All',
  sort: 'popular' as const,
  dir: 'desc' as const,
  season: 'all',
  release: 'all' as const,
  list: 'all' as const,
  q: '',
  library: 'all' as const,
  page: 1,
};

const noop = () => {};

describe('DiscoverView', () => {
  it('adds aria-label and password-manager ignore attributes to the search input', () => {
    const html = renderToStaticMarkup(
      createElement(DiscoverView, {
        query: baseQuery,
        onQueryChange: noop,
        isAdmin: true,
        items: [],
        downloads: [],
        aniListConnected: false,
        onOpenItem: noop,
        onWatchItem: noop,
        onDownload: noop,
        onToggleInCatalog: noop,
      })
    );
    expect(html).toContain('aria-label="Search discover"');
    expect(html).toContain('data-lpignore="true"');
    expect(html).toContain('data-1p-ignore="true"');
  });

  it('keys library overlay by mediaType:tmdbId so anime-movie and anime-series do not collide', () => {
    const animeMovieInLibrary = createItem({
      id: 'lib-movie-555',
      tmdbId: 555,
      category: 'anime',
      format: 'anime-movie',
      title: 'Shared ID Film (Library)',
      libraryStatus: 'ready',
      inWatchlist: true,
    });
    const remoteMovie = createItem({
      id: 'disc-movie-555',
      tmdbId: 555,
      category: 'anime',
      format: 'anime-movie',
      title: 'Shared ID Film (Discover)',
      libraryStatus: 'discover',
      inWatchlist: false,
    });
    const remoteSeries = createItem({
      id: 'disc-tv-555',
      tmdbId: 555,
      category: 'anime',
      format: 'anime-series',
      title: 'Shared ID Series (Discover)',
      libraryStatus: 'discover',
      inWatchlist: false,
    });

    const props = {
      query: baseQuery,
      onQueryChange: noop,
      isAdmin: true,
      items: [animeMovieInLibrary],
      downloads: [],
      aniListConnected: false,
      onOpenItem: noop,
      onWatchItem: noop,
      onDownload: noop,
      onToggleInCatalog: noop,
    };

    // Initial render populates state slots:
    // 0: remoteItems, 1: availableGenres, 2: totalPages, 3: loading, 4: loadFailed, 5: retryNonce, 6: inputValue
    hookState.index = 0;
    DiscoverView(props);
    hookState.slots[0] = [remoteMovie, remoteSeries];
    hookState.slots[3] = false;

    hookState.index = 0;
    const tree = DiscoverView(props);
    const cards = collectElements(tree).filter((el) => el.type === PosterCard);
    expect(cards).toHaveLength(2);

    const renderedItems = cards.map((card) => (card.props as { item: MediaItem }).item);
    expect(renderedItems[0]).toBe(animeMovieInLibrary);
    expect(renderedItems[1]).toBe(remoteSeries);
    expect(renderedItems[1].libraryStatus).toBe('discover');
  });
});
