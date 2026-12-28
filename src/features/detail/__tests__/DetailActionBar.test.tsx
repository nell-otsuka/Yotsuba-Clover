import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { MediaItem } from '../../../types';
import { createDownload, createItem } from '../../../utils/__tests__/fixtures';
import { DetailActionBar } from '../DetailActionBar';

function renderBar(itemPatch: Partial<MediaItem>) {
  const item = createItem(itemPatch);
  const handlers = {
    onStopRewatch: vi.fn(),
    onWatch: vi.fn(),
    onPlayMpv: vi.fn(),
    onOpenReleases: vi.fn(),
    onOpenArtwork: vi.fn(),
    onDeleteTitle: vi.fn(),
    onFetchSubtitles: vi.fn(),
    onToggleInCatalog: vi.fn(),
  };
  render(
    <DetailActionBar
      item={item}
      state={{ hasPlayableMedia: true, isAdmin: true, hasExternalPlayers: false }}
      handlers={handlers}
    />
  );
  return { item, handlers, user: userEvent.setup() };
}

const pickRelease = () => screen.queryByRole('button', { name: 'Pick Release' });

describe('DetailActionBar', () => {
  it.each<[string, Partial<MediaItem>]>([
    ['a Discover title', { libraryStatus: 'discover' }],
    ['a saved title', { libraryStatus: 'saved', inWatchlist: true }],
    ['an installed movie', { format: 'movie', sizeGB: 3.8 }],
    ['an installed series', { format: 'tv' }],
    ['an installed title that counts as upcoming', { releaseStatus: 'Upcoming' }],
    ['a title that is releasing', { libraryStatus: 'discover', releaseStatus: 'Releasing' }],
    ['a released title', { libraryStatus: 'discover', releaseStatus: 'Released' }],
    ['a finished title', { libraryStatus: 'discover', releaseStatus: 'Finished' }],
  ])('picks a release for %s', async (_name, patch) => {
    const { item, handlers, user } = renderBar(patch);
    await user.click(pickRelease()!);
    expect(handlers.onOpenReleases).toHaveBeenCalledExactlyOnceWith(item);
    expect(screen.queryByText('Replace Release')).not.toBeInTheDocument();
  });

  it.each<[string, Partial<MediaItem>, string, string]>([
    ['a new title', { releaseStatus: 'Upcoming' }, 'Add to Library', 'Add to Library'],
    ['a new title in small letters', { releaseStatus: 'upcoming' }, 'Add to Library', 'Add to Library'],
    [
      'a saved title',
      { libraryStatus: 'saved', inWatchlist: true, releaseStatus: 'Upcoming' },
      'Remove from Library',
      'In Library',
    ],
  ])('offers only the library while %s is not out', async (_name, patch, name, text) => {
    const { item, handlers, user } = renderBar({ libraryStatus: 'discover', ...patch });
    expect(pickRelease()).not.toBeInTheDocument();
    const button = screen.getByRole('button', { name });
    expect(button).toHaveTextContent(text);
    await user.click(button);
    expect(handlers.onToggleInCatalog).toHaveBeenCalledExactlyOnceWith(item);
  });

  it('says that a release is being replaced', () => {
    renderBar({
      format: 'movie',
      downloads: [createDownload({ format: 'movie', season: null, replacing: true })],
    });
    expect(screen.getByRole('button', { name: 'Replacing release' })).toHaveTextContent('Replacing...');
    expect(pickRelease()).not.toBeInTheDocument();
  });

  it.each<[string, Partial<MediaItem>]>([
    ['an installed', { format: 'tv', jellyfinId: 'jf-1' }],
    ['a saved', { libraryStatus: 'saved', inWatchlist: true, tmdbId: 42 }],
  ])('keeps the other actions of %s title in a menu', async (_name, patch) => {
    const { item, handlers, user } = renderBar(patch);
    expect(screen.queryByText('Change Artwork')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'More actions' }));
    await user.click(screen.getByRole('menuitem', { name: 'Change Artwork' }));
    expect(handlers.onOpenArtwork).toHaveBeenCalledExactlyOnceWith(item);
  });
});
