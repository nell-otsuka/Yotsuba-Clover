import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { discoverApi } from '../../../api/arrApi';
import { createItem } from '../../../utils/__tests__/fixtures';
import { CommandPalette } from '../CommandPalette';

const items = [
  createItem({ id: '1', tmdbId: 1, title: 'Alpha', studio: 'Studio A', studios: ['Secondary One'] }),
  createItem({ id: '2', tmdbId: 2, title: 'Beta', studio: 'Studio B', studios: ['Kyoto Animation'] }),
  createItem({ id: '3', tmdbId: 3, title: 'Gamma', studio: 'Studio C' }),
];

function renderPalette() {
  const onClose = vi.fn();
  const onOpenItem = vi.fn();
  const palette = (open: boolean) => (
    <CommandPalette open={open} canViewAdmin items={items} onClose={onClose} onOpenItem={onOpenItem} />
  );
  const view = render(palette(true));
  return {
    user: userEvent.setup(),
    onClose,
    onOpenItem,
    setOpen: (open: boolean) => view.rerender(palette(open)),
  };
}

const searchBox = () => screen.getByRole('combobox', { name: 'Search titles' });
const selected = () => screen.getByRole('option', { selected: true });

function expectSelected(title: string) {
  expect(selected()).toHaveTextContent(title);
  expect(searchBox()).toHaveAttribute('aria-activedescendant', selected().id);
}

afterEach(() => vi.restoreAllMocks());

describe('CommandPalette', () => {
  it('is ready to type in, and tells screen readers which title is chosen', () => {
    renderPalette();
    expect(searchBox()).toHaveFocus();
    expect(searchBox()).toHaveAttribute('aria-expanded', 'true');
    expect(searchBox()).toHaveAttribute('aria-controls', screen.getByRole('listbox').id);
    expect(screen.getAllByRole('option')).toHaveLength(3);
    expectSelected('Alpha');
  });

  it('keeps password managers away from the search', () => {
    renderPalette();
    expect(searchBox()).toHaveAttribute('data-lpignore', 'true');
    expect(searchBox()).toHaveAttribute('data-1p-ignore', 'true');
  });

  it('moves with the arrow keys, Home and End, and opens the chosen title on Enter', async () => {
    const { user, onClose, onOpenItem } = renderPalette();
    await user.keyboard('{ArrowDown}');
    expectSelected('Beta');
    await user.keyboard('{ArrowDown}');
    expectSelected('Gamma');
    await user.keyboard('{ArrowUp}');
    expectSelected('Beta');
    await user.keyboard('{End}');
    expectSelected('Gamma');
    await user.keyboard('{Home}');
    expectSelected('Alpha');

    await user.keyboard('{ArrowDown}{Enter}');
    expect(onOpenItem).toHaveBeenCalledExactlyOnceWith(items[1]);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('finds a title by its second studio and chooses the first match again', async () => {
    vi.spyOn(discoverApi, 'browse').mockResolvedValue({ items: [] } as never);
    const { user, onOpenItem } = renderPalette();
    await user.keyboard('{End}');
    expectSelected('Gamma');

    await user.type(searchBox(), 'kyoto');
    expect(screen.getAllByRole('option')).toHaveLength(1);
    expectSelected('Beta');
    await user.keyboard('{Enter}');
    expect(onOpenItem).toHaveBeenCalledExactlyOnceWith(items[1]);
  });

  it('starts from the beginning when it is opened again', async () => {
    vi.spyOn(discoverApi, 'browse').mockResolvedValue({ items: [] } as never);
    const { user, setOpen } = renderPalette();
    await user.type(searchBox(), 'a');
    await user.keyboard('{End}');
    expectSelected('Gamma');

    setOpen(false);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    setOpen(true);
    expect(searchBox()).toHaveValue('');
    expect(searchBox()).toHaveFocus();
    expectSelected('Alpha');
  });

  it('lists the library, then anime, movies and shows, without repeating a title', async () => {
    const found = (id: number, title: string, format: 'movie' | 'tv') =>
      createItem({ id: `tmdb-${id}`, tmdbId: id, title, format, libraryStatus: 'discover' });
    const anime = createItem({
      id: 'anilist-5', tmdbId: 0, title: 'Alpha Two', libraryStatus: 'discover', anilist: { id: 5, isShared: false },
    });
    const own = { ...anime, id: 'anilist-6', title: 'Alpha One', anilist: { id: 6, isShared: false, titleKey: 'tv:1' } };
    const film = found(8, 'Alphabet Film', 'movie');
    const browse = vi.spyOn(discoverApi, 'browse').mockImplementation(async ({ tab }) =>
      ({ items: tab === 'anime' ? [own, anime] : [found(7, 'Alphabet Show', 'tv'), film] }) as never
    );
    const { user, onOpenItem } = renderPalette();
    await user.type(searchBox(), 'alpha{Enter}');
    expect(onOpenItem).toHaveBeenCalledExactlyOnceWith(items[0]);

    await screen.findByRole('option', { name: /Alphabet Show/ });
    const names = screen.getAllByRole('option').map((option) => option.textContent);
    expect(names).toHaveLength(4);
    ['Alpha', 'Alpha Two', 'Alphabet Film', 'Alphabet Show'].forEach((name, i) =>
      expect(names[i]).toContain(name)
    );
    expect(browse).toHaveBeenCalledTimes(2);
    await user.click(screen.getByRole('option', { name: /Alphabet Film/ }));
    expect(onOpenItem).toHaveBeenLastCalledWith(film);
  });

  it('shows the movies when AniList does not answer, and searches at once on Enter', async () => {
    const film = createItem({ id: 'tmdb-8', tmdbId: 8, title: 'Zebra', format: 'movie', libraryStatus: 'discover' });
    const browse = vi.spyOn(discoverApi, 'browse').mockImplementation(async ({ tab }) => {
      if (tab === 'anime') throw new Error('AniList does not answer');
      return { items: [film] } as never;
    });
    const { user } = renderPalette();
    await user.type(searchBox(), 'ze');
    expect(browse).not.toHaveBeenCalled();
    await user.keyboard('{Enter}');
    expect(browse).toHaveBeenCalledTimes(2);
    expect(await screen.findByRole('option', { name: /Zebra/ })).toBeInTheDocument();
    expect(screen.getByText(/Could not search Anime/)).toBeInTheDocument();
    expect(screen.queryByText('No titles match your search')).not.toBeInTheDocument();
  });

  it('closes on Escape', async () => {
    const { user, onClose } = renderPalette();
    await user.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
