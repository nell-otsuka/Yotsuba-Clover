import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { libraryApi } from '../../../api/libraryApi';
import { createItem } from '../../../utils/__tests__/fixtures';
import { ArtworkPickerModal } from '../ArtworkPickerModal';
import { ReleasePickerModal } from '../ReleasePickerModal';

const noop = () => {};

describe('ReleasePickerModal and ArtworkPickerModal polish', () => {
  it('excludes Season 0 from downloadable seasons and has a close button', () => {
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

    render(
      <ReleasePickerModal
        request={{ item }}
        downloads={[]}
        freeGB={120}
        onClose={noop}
        onPick={noop}
      />
    );

    // Phones and wider screens each have the menu
    const [season] = screen.getAllByRole('button', { name: 'Season' });
    expect(season).toHaveTextContent('Season 2');
    fireEvent.click(season);
    expect(screen.getAllByRole('option').map((option) => option.textContent)).not.toContain('Season 0');
    expect(screen.getByRole('button', { name: 'Close' })).toHaveAttribute('type', 'button');
  });

  it('keeps scrollbar gutter stability and role="alert" on ArtworkPickerModal errors', async () => {
    const spy = vi
      .spyOn(libraryApi, 'getTmdbRemoteImages')
      .mockRejectedValueOnce(new Error('Artwork service unavailable'));
    const item = createItem({
      format: 'tv',
      tmdbId: 4242,
      jellyfinId: undefined,
      libraryStatus: 'saved',
    });

    render(
      <ArtworkPickerModal item={item} onClose={noop} onApplied={noop} onFailed={noop} />
    );

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Artwork service unavailable');
    expect(document.body.querySelector('.overflow-y-auto.\\[scrollbar-gutter\\:stable\\]')).not.toBeNull();
    expect(screen.getByRole('button', { name: 'Close' })).toHaveAttribute('type', 'button');
    spy.mockRestore();
  });
});
