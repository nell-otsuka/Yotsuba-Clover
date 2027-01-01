import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { MediaItem } from '../../../types';
import { createItem } from '../../../utils/__tests__/fixtures';
import { ContinueWatchingCard } from '../ContinueWatchingCard';

function renderCard(item: MediaItem) {
  const handlers = { onOpen: vi.fn(), onWatch: vi.fn(), onMark: vi.fn(), onLeave: vi.fn() };
  render(<ContinueWatchingCard items={[item]} {...handlers} />);
  return { handlers, user: userEvent.setup() };
}

describe('ContinueWatchingCard', () => {
  it('opens, resumes, marks and removes, each with its own button', async () => {
    const item = createItem({ title: 'Dungeon Meshi', resumeMinutes: 12, resumeEpisode: 3, resumeSeason: 1 });
    const { handlers, user } = renderCard(item);

    await user.click(screen.getByRole('button', { name: 'Open Dungeon Meshi' }));
    expect(handlers.onOpen).toHaveBeenCalledExactlyOnceWith(item);
    await user.click(screen.getByRole('button', { name: 'Resume Episode 3' }));
    expect(handlers.onWatch).toHaveBeenCalledExactlyOnceWith(item);

    const menu = screen.getByRole('button', { name: 'More actions for Dungeon Meshi' });
    await user.click(menu);
    await user.click(screen.getByRole('menuitem', { name: 'Mark Episode 3 as Watched' }));
    expect(handlers.onMark).toHaveBeenCalledExactlyOnceWith(item, {
      watched: true,
      episodes: [{ season: 1, number: 3 }],
    });
    await user.click(menu);
    await user.click(screen.getByRole('menuitem', { name: 'Remove from Continue Watching' }));
    expect(handlers.onLeave).toHaveBeenCalledExactlyOnceWith(item);
    expect(handlers.onOpen).toHaveBeenCalledTimes(1);
  });

  it('calls a special a special, with the time that is left of it', () => {
    renderCard(
      createItem({
        title: 'Special OVA',
        seasonsCount: 2,
        resumeMinutes: 10,
        resumeRuntimeMin: 48,
        resumeEpisode: 1,
        resumeSeason: 0,
      })
    );
    expect(screen.getByText('Special 1')).toBeInTheDocument();
    expect(screen.getByText('38m left')).toBeInTheDocument();
    expect(screen.queryByText('S1 Episode 1')).not.toBeInTheDocument();
  });

  it('calls a counted season-0 episode Episode 1 on an AniList card', () => {
    renderCard(
      createItem({
        id: 'al-3',
        entryId: 3,
        title: 'Special Card',
        seasonsCount: 1,
        joined: { 0: { from: -40, to: 2, numbers: { 42: 1, 43: 2 } } },
        resumeMinutes: 10,
        resumeRuntimeMin: 24,
        resumeEpisode: 42,
        resumeSeason: 0,
      })
    );
    expect(screen.getByText('Episode 1')).toBeInTheDocument();
    expect(screen.queryByText('Special 42')).not.toBeInTheDocument();
  });
});
