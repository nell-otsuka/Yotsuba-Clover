import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { createItem } from '../../../utils/__tests__/fixtures';
import { PosterCard } from '../PosterCard';

function renderCard(itemPatch: Parameters<typeof createItem>[0]) {
  const item = createItem({ title: 'Frieren', ...itemPatch });
  const handlers = {
    onOpen: vi.fn(),
    onWatch: vi.fn(),
    onDownload: vi.fn(),
    onToggleInCatalog: vi.fn(),
  };
  const view = render(<PosterCard item={item} {...handlers} />);
  return { item, handlers, user: userEvent.setup(), unmount: view.unmount };
}

const buttonNames = () => screen.getAllByRole('button').map((b) => b.getAttribute('aria-label'));

describe('PosterCard', () => {
  it('offers no release for a title that is not out yet', () => {
    renderCard({ libraryStatus: 'discover', releaseStatus: 'Upcoming' });
    expect(buttonNames()).toEqual(['Open Frieren', 'Add to Library']);
  });

  it.each(['Releasing', 'Released', 'Finished'])(
    'offers a release for a title that is %s and not installed',
    (releaseStatus) => {
      renderCard({ libraryStatus: 'discover', releaseStatus });
      expect(buttonNames()).toEqual(['Open Frieren', 'Pick Release', 'Add to Library']);
      expect(screen.getByTitle('Pick Release')).toBeInTheDocument();
    }
  );

  it('watches an installed title, also when it counts as upcoming', async () => {
    const { user, item, handlers } = renderCard({ libraryStatus: 'ready', releaseStatus: 'Upcoming' });
    await user.click(screen.getByRole('button', { name: 'Watch Now' }));
    expect(handlers.onWatch).toHaveBeenCalledExactlyOnceWith(item);
    expect(handlers.onOpen).not.toHaveBeenCalled();
  });

  it('does only what the pressed button says', async () => {
    const { user, item, handlers } = renderCard({ libraryStatus: 'discover', releaseStatus: 'Released' });
    await user.click(screen.getByRole('button', { name: 'Pick Release' }));
    expect(handlers.onDownload).toHaveBeenCalledExactlyOnceWith(item);
    await user.click(screen.getByRole('button', { name: 'Add to Library' }));
    expect(handlers.onToggleInCatalog).toHaveBeenCalledExactlyOnceWith(item);
    expect(handlers.onOpen).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Open Frieren' }));
    expect(handlers.onOpen).toHaveBeenCalledExactlyOnceWith(item);
  });

  it('reaches every button with the keyboard', async () => {
    const { user, item, handlers } = renderCard({ libraryStatus: 'discover', releaseStatus: 'Released' });
    for (const name of ['Open Frieren', 'Pick Release', 'Add to Library']) {
      await user.tab();
      expect(screen.getByRole('button', { name })).toHaveFocus();
    }
    await user.keyboard('{Enter}');
    expect(handlers.onToggleInCatalog).toHaveBeenCalledExactlyOnceWith(item);
  });

  it.each([
    ['ready', false, null],
    ['ready', true, 'Installed'],
    ['saved', true, 'In Library'],
    ['saved', false, 'Not Installed'],
    ['discover', true, null],
  ] as const)('marks a %s title (between others: %s) as %s', (libraryStatus, marksInstalled, mark) => {
    render(
      <PosterCard
        item={createItem({ libraryStatus, inWatchlist: libraryStatus !== 'discover' })}
        marksInstalled={marksInstalled}
        onOpen={vi.fn()}
      />
    );
    const marks = screen.queryAllByRole('img', { name: /./ }).map((el) => el.getAttribute('aria-label'));
    expect(marks.filter((label) => label !== null && /Installed|Library/.test(label))).toEqual(mark ? [mark] : []);
  });
});
