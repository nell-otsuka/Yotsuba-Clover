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

  it('lists Discover titles after the library, without repeating a title that is in both', async () => {
    const found = createItem({ id: 'tmdb-9', tmdbId: 9, title: 'Alphabet', libraryStatus: 'discover' });
    vi.spyOn(discoverApi, 'browse').mockResolvedValue({
      items: [createItem({ id: 'tmdb-1', tmdbId: 1, title: 'Alpha' }), found],
    } as never);
    const { user, onOpenItem } = renderPalette();
    await user.type(searchBox(), 'alpha');

    const discovered = await screen.findByRole('option', { name: /Alphabet/ });
    const options = screen.getAllByRole('option');
    expect(options).toHaveLength(2);
    expect(options[1]).toBe(discovered);
    await user.click(discovered);
    expect(onOpenItem).toHaveBeenCalledExactlyOnceWith(found);
  });

  it('closes on Escape', async () => {
    const { user, onClose } = renderPalette();
    await user.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
