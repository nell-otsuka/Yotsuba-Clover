import { render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createItem } from '../../../utils/__tests__/fixtures';

const browseDiscoverMock = vi.fn();

vi.mock('../../../hooks/useDiscoverSearch', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  browseDiscover: (...args: unknown[]) => browseDiscoverMock(...args),
}));

vi.mock('../../../hooks/useFeatures', async () => {
  const { FULL_HOST, readFeatures } = await import('../../../utils/features');
  return { useFeatures: () => readFeatures(FULL_HOST) };
});

import { DiscoverView } from '../DiscoverView';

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
  beforeEach(() => {
    browseDiscoverMock.mockReset();
    browseDiscoverMock.mockResolvedValue({ items: [], totalPages: 1 });
  });

  it('adds aria-label and password-manager ignore attributes to the search input', async () => {
    render(
      <DiscoverView
        query={baseQuery}
        onQueryChange={noop}
        isAdmin
        items={[]}
        downloads={[]}
        aniListConnected={false}
        onOpenItem={noop}
        onWatchItem={noop}
        onDownload={noop}
        onToggleInCatalog={noop}
        notify={noop}
      />
    );
    const input = await screen.findByRole('textbox', { name: 'Search discover' });
    expect(input).toHaveAttribute('data-lpignore', 'true');
    expect(input).toHaveAttribute('data-1p-ignore', 'true');
  });

  it('keys library overlay by mediaType:tmdbId so anime-movie and anime-series do not collide', async () => {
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
    browseDiscoverMock.mockResolvedValue({
      items: [remoteMovie, remoteSeries],
      totalPages: 1,
    });

    const onOpenItem = vi.fn();
    render(
      <DiscoverView
        query={baseQuery}
        onQueryChange={noop}
        isAdmin
        items={[animeMovieInLibrary]}
        downloads={[]}
        aniListConnected={false}
        onOpenItem={onOpenItem}
        onWatchItem={noop}
        onDownload={noop}
        onToggleInCatalog={noop}
        notify={noop}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('Shared ID Film (Library)')).toBeInTheDocument();
    });
    expect(screen.queryByText('Shared ID Film (Discover)')).not.toBeInTheDocument();
    expect(screen.getByText('Shared ID Series (Discover)')).toBeInTheDocument();
    expect(screen.getAllByRole('img', { name: 'Installed' })).toHaveLength(1);
  });
});
