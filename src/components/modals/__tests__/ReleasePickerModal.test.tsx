import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { downloadsApi } from '../../../api/downloadsApi';
import { libraryApi } from '../../../api/libraryApi';
import { createItem } from '../../../utils/__tests__/fixtures';
import { ArtworkPickerModal } from '../ArtworkPickerModal';
import { ReleasePickerModal } from '../ReleasePickerModal';

const noop = () => {};

describe('ReleasePickerModal and ArtworkPickerModal', () => {
  it('starts with the missing season, lists specials last, and can be closed', () => {
    vi.spyOn(downloadsApi, 'searchReleases').mockResolvedValue(undefined);
    const item = createItem({
      format: 'tv',
      libraryStatus: 'ready',
      episodes: [
        {
          season: 0,
          number: 1,
          title: 'OVA Special',
          overview: '',
          durationMin: 24,
          airDate: '2024-01-01',
          still: '',
          downloaded: false,
          watched: false,
        },
        {
          season: 1,
          number: 1,
          title: 'Episode 1',
          overview: '',
          durationMin: 24,
          airDate: '2024-01-08',
          still: '',
          downloaded: true,
          watched: false,
        },
        {
          season: 2,
          number: 1,
          title: 'Episode 1',
          overview: '',
          durationMin: 24,
          airDate: '2025-01-08',
          still: '',
          downloaded: false,
          watched: false,
        },
      ],
    });

    const onClose = vi.fn();
    render(
      <ReleasePickerModal
        request={{ item }}
        downloads={[]}
        freeGB={120}
        onClose={onClose}
        onPick={noop}
      />
    );

    // Phones and wider screens each have the menu
    const [season] = screen.getAllByRole('button', { name: 'Season' });
    expect(season).toHaveTextContent('Season 2');
    fireEvent.click(season);
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual([
      'All Seasons',
      'Season 1, Installed',
      'Season 2',
      'Specials',
    ]);
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('announces why artwork could not be loaded, and can still be closed', async () => {
    const spy = vi
      .spyOn(libraryApi, 'getTmdbRemoteImages')
      .mockRejectedValueOnce(new Error('Artwork service unavailable'));
    const item = createItem({
      format: 'tv',
      tmdbId: 4242,
      jellyfinId: undefined,
      libraryStatus: 'saved',
    });

    const onClose = vi.fn();
    render(
      <ArtworkPickerModal item={item} onClose={onClose} onApplied={noop} onFailed={noop} />
    );

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Artwork service unavailable');
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(onClose).toHaveBeenCalledTimes(1);
    spy.mockRestore();
  });
});
