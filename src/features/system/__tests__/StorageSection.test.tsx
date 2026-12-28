import type { ComponentProps } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { createItem } from '../../../utils/__tests__/fixtures';
import { StorageSection } from '../StorageSection';

const readyItems = [
  createItem({
    id: 'a1',
    tmdbId: 1,
    category: 'anime',
    format: 'anime-series',
    title: 'Frieren',
    sizeGB: 28.4,
    installedEpisodes: 1,
    lastPlayedAt: '2026-12-20T00:00:00.000Z',
  }),
  createItem({
    id: 'm1',
    tmdbId: 2,
    category: 'movies',
    format: 'movie',
    title: 'Interstellar',
    sizeGB: 18.2,
  }),
  createItem({
    id: 't1',
    tmdbId: 3,
    category: 'tv',
    format: 'tv',
    title: 'Severance',
    sizeGB: 14.0,
    installedEpisodes: 2,
  }),
];

function renderView(overrides: Partial<ComponentProps<typeof StorageSection>> = {}) {
  const handlers = { onOpenReleases: vi.fn(), onDeleteTitle: vi.fn(), onOpenItem: vi.fn() };
  render(
    <StorageSection
      isAdmin
      freeSpaceGB={120}
      totalSpaceGB={500}
      items={readyItems}
      {...handlers}
      {...overrides}
    />
  );
  return { handlers, user: userEvent.setup() };
}

const listTitles = () =>
  screen.getAllByRole('button', { name: /^Open / }).map((b) => b.getAttribute('aria-label')!.slice(5));

/** Text that is written in more than one piece. */
const total = (text: string) => screen.getByText((_, el) => el?.tagName === 'SPAN' && el.textContent === text);

describe('StorageSection', () => {
  it('says what takes the space', () => {
    renderView();
    expect(total('60.6 GB used')).toBeInTheDocument();
    expect(screen.getByText('120 GB free of 500 GB')).toBeInTheDocument();
    for (const part of ['Anime: 28.4 GB', 'Movies: 18.2 GB', 'TV Shows: 14 GB', 'Other Files:', 'Free space:']) {
      expect(screen.getByTitle(new RegExp(`^${part}`))).toBeInTheDocument();
    }
    expect(screen.getByText('1 Episode')).toBeInTheDocument();
    expect(screen.getByText('2 Episodes')).toBeInTheDocument();
    expect(screen.getByText('Movie')).toBeInTheDocument();
    expect(screen.getAllByText('Not watched by you')).toHaveLength(2);
  });

  it('replaces or deletes the title of the row', async () => {
    const { handlers, user } = renderView();
    expect(listTitles()).toEqual(['Frieren', 'Interstellar', 'Severance']);
    await user.click(screen.getAllByRole('button', { name: 'Pick Release' })[1]);
    expect(handlers.onOpenReleases).toHaveBeenCalledExactlyOnceWith(readyItems[1]);
    await user.click(screen.getAllByRole('button', { name: 'Delete Files' })[2]);
    expect(handlers.onDeleteTitle).toHaveBeenCalledExactlyOnceWith(readyItems[2]);
  });

  it('finds a title by its name', async () => {
    const { user } = renderView();
    const search = screen.getByRole('textbox', { name: 'Search installed titles' });
    expect(search).toHaveAttribute('autocomplete', 'off');
    expect(search).toHaveAttribute('data-lpignore', 'true');
    expect(search).toHaveAttribute('data-1p-ignore', 'true');
    await user.type(search, 'sever');
    expect(listTitles()).toEqual(['Severance']);
    await user.click(screen.getByRole('button', { name: 'Clear search' }));
    expect(listTitles()).toHaveLength(3);
  });

  it('shows the 6 largest titles first, and all of them on request', async () => {
    const { user } = renderView({
      items: Array.from({ length: 8 }, (_, idx) =>
        createItem({ id: `item-${idx}`, tmdbId: idx + 1, title: `Show ${idx + 1}`, sizeGB: 20 - idx })
      ),
    });
    expect(listTitles()).toEqual(['Show 1', 'Show 2', 'Show 3', 'Show 4', 'Show 5', 'Show 6']);
    await user.click(screen.getByRole('button', { name: 'Show All 8' }));
    expect(listTitles()).toHaveLength(8);
    await user.click(screen.getByRole('button', { name: 'Show Less' }));
    expect(listTitles()).toHaveLength(6);
  });

  it('still lists the titles when the size of the disk is unknown', () => {
    renderView({ totalSpaceGB: 0, freeSpaceGB: 0 });
    expect(screen.queryByText(/free of/)).not.toBeInTheDocument();
    expect(screen.queryByTitle(/^Other Files:/)).not.toBeInTheDocument();
    expect(total('60.6 GB used')).toBeInTheDocument();
    expect(listTitles()).toContain('Frieren');
    expect(screen.getAllByRole('button', { name: 'Pick Release' })).toHaveLength(3);
  });

  it('shows the full size of the titles even when the disk reports less', () => {
    renderView({ totalSpaceGB: 100, freeSpaceGB: 90 });
    expect(total('60.6 GB used')).toBeInTheDocument();
    expect(screen.getByText('90 GB free of 100 GB')).toBeInTheDocument();
  });

  it('only shows the titles to people who are no admin', () => {
    renderView({ isAdmin: false });
    expect(listTitles()).toContain('Frieren');
    expect(screen.queryByRole('button', { name: /Pick Release|Delete/ })).not.toBeInTheDocument();
  });
});
