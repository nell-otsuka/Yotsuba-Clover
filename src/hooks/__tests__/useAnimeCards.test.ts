import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { discoverApi } from '../../api/arrApi';
import { libraryApi } from '../../api/libraryApi';
import { createItem } from '../../utils/__tests__/fixtures';
import { useAnimeCards } from '../useAnimeCards';
import { createDeferred } from './watchFixtures';

const card = (titleKey?: string, isShared = false) =>
  createItem({ id: 'anilist-4', tmdbId: 0, libraryStatus: 'discover', anilist: { id: 4, titleKey, isShared } });
const own = createItem({ id: 'jf-1', tmdbId: 10 });

function renderCards() {
  const actions = {
    onOpenItem: vi.fn(),
    onWatchItem: vi.fn(),
    onDownload: vi.fn(),
    onToggleInCatalog: vi.fn<(item: unknown) => Promise<void> | void>(),
  };
  const notify = vi.fn();
  const view = renderHook(() => useAnimeCards([own], actions, notify));
  return { ...view, ...actions, notify };
}

describe('useAnimeCards', () => {
  afterEach(() => vi.restoreAllMocks());

  it('acts on the title of the library', async () => {
    const { result, onWatchItem, onDownload } = renderCards();
    act(() => result.current.onWatch(card('tv:10')));
    await waitFor(() => expect(onWatchItem).toHaveBeenCalledExactlyOnceWith(own));
    act(() => result.current.onDownload(card('tv:10')));
    await waitFor(() => expect(onDownload).toHaveBeenCalledExactlyOnceWith(own));
  });

  it('adds the whole title, once, and shows it right away', async () => {
    const detail = createDeferred<never>();
    const getDetail = vi.spyOn(libraryApi, 'getTmdbDetail').mockReturnValue(detail.promise);
    const { result, onToggleInCatalog } = renderCards();
    act(() => result.current.onToggle(card('tv:20')));
    act(() => result.current.onToggle(card('tv:20')));
    expect(result.current.show(card('tv:20')).inWatchlist).toBe(true);
    await act(async () => detail.resolve({ title: 'Whole Series', format: 'anime-series' } as never));
    expect(getDetail).toHaveBeenCalledExactlyOnceWith('tv', 20);
    expect(onToggleInCatalog).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ tmdbId: 20, title: 'Whole Series' })
    );
    await waitFor(() => expect(result.current.show(card('tv:20')).inWatchlist).toBe(false));
  });

  it('asks the server for a title no list has, and says when nobody knows it', async () => {
    const find = vi.spyOn(discoverApi, 'findAnimeTitle').mockResolvedValue({ titleKey: 'tv:10' });
    const { result, onDownload, notify } = renderCards();
    act(() => result.current.onDownload(card()));
    await waitFor(() => expect(onDownload).toHaveBeenCalledExactlyOnceWith(own));
    find.mockResolvedValue({ titleKey: null });
    act(() => result.current.onDownload(card()));
    await waitFor(() => expect(notify).toHaveBeenCalledTimes(1));
    expect(onDownload).toHaveBeenCalledTimes(1);
  });

  it('opens the page of a series with several entries, where the season is chosen', () => {
    const { result, onOpenItem, onDownload } = renderCards();
    act(() => result.current.onDownload(card('tv:10', true)));
    expect(onOpenItem).toHaveBeenCalledTimes(1);
    expect(onDownload).not.toHaveBeenCalled();
    // Taking an installed series out from the card of one season would be a surprise
    expect(result.current.canToggle(card('tv:10', true))).toBe(false);
    expect(result.current.canToggle(card('tv:20', true))).toBe(true);
  });
});
