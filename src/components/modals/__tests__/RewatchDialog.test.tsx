import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { createEpisode } from '../../../hooks/__tests__/watchFixtures';
import { createItem } from '../../../utils/__tests__/fixtures';
import { RewatchDialog } from '../RewatchDialog';
import type { RewatchRequest } from '../RewatchDialog';

function createWatchedSeries(id: string) {
  return createItem({
    id,
    tmdbId: id === 'series-a' ? 101 : 202,
    category: 'tv',
    episodes: [
      createEpisode(1, { season: 1, watched: true }),
      createEpisode(1, { season: 2, watched: true }),
    ],
  });
}

describe('RewatchDialog', () => {
  it('resets the season choice to All Seasons when opened for a different series', async () => {
    const user = userEvent.setup();
    const onStart = vi.fn();
    const onClose = vi.fn();
    const requestA: RewatchRequest = { item: createWatchedSeries('series-a'), inMpv: false };
    const requestB: RewatchRequest = { item: createWatchedSeries('series-b'), inMpv: false };

    const dialog = (request: RewatchRequest | null) => (
      <RewatchDialog
        request={request}
        aniListSyncs={false}
        onJustPlay={vi.fn()}
        onStart={onStart}
        onNotify={vi.fn()}
        onClose={onClose}
      />
    );

    const { rerender } = render(dialog(requestA));

    // Select Season 2 for Series A
    const select = screen.getByRole('button', { name: 'Seasons to Rewatch' });
    await user.click(select);
    await user.click(screen.getByRole('option', { name: 'Season 2' }));
    expect(select).toHaveTextContent('Season 2');

    // Close and open for Series B
    rerender(dialog(null));
    rerender(dialog(requestB));

    expect(screen.getByRole('button', { name: 'Seasons to Rewatch' })).toHaveTextContent(
      'All Seasons'
    );
    await user.click(screen.getByRole('button', { name: 'Start Rewatch' }));
    expect(onStart).toHaveBeenCalledWith(requestB, [1, 2]);
  });
});
