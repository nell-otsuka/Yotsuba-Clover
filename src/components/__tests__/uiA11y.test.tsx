import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { createSync, createUser } from '../../hooks/__tests__/watchFixtures';
import { Sidebar } from '../layout/Sidebar';
import { TopBar } from '../layout/TopBar';

const admin = createUser({ role: 'admin', syncplayEnabled: false });

describe('Sidebar', () => {
  it('names the open page and goes to another one', async () => {
    const onSelect = vi.fn();
    render(
      <Sidebar
        activeTab="movies"
        onSelect={onSelect}
        hasNewSeasons={false}
        activeDownloadsCount={0}
        stuckDownloadsCount={0}
        health="healthy"
        currentUser={admin}
      />
    );
    const nav = within(screen.getByRole('navigation', { name: 'Main navigation' }));
    expect(nav.getAllByRole('button', { current: 'page' })).toEqual([
      nav.getByRole('button', { name: 'Movies' }),
    ]);
    await userEvent.click(nav.getByRole('button', { name: 'Schedule' }));
    expect(onSelect).toHaveBeenCalledExactlyOnceWith('schedule');
  });
});

describe('TopBar', () => {
  it('opens a random title and the search', async () => {
    const onShuffle = vi.fn();
    const onOpenSearch = vi.fn();
    render(
      <TopBar
        activeTab="anime"
        currentUser={admin}
        onOpenSearch={onOpenSearch}
        onShuffle={onShuffle}
        onOpenProfileSettings={vi.fn()}
        onSignOut={vi.fn()}
        watchParty={{
          parties: [],
          arePartiesLoaded: true,
          sync: createSync(),
          onJoinParty: vi.fn(),
          onOpenParty: vi.fn(),
          onJoinExternalRoom: vi.fn(),
          onSaveRooms: vi.fn(),
        }}
      />
    );
    await userEvent.click(screen.getByRole('button', { name: 'Open a Random Title' }));
    expect(onShuffle).toHaveBeenCalledTimes(1);
    expect(onOpenSearch).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Search' }));
    expect(onOpenSearch).toHaveBeenCalledTimes(1);
  });
});
