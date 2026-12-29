import { renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { libraryApi } from '../../api/libraryApi';
import { createItem } from '../../utils/__tests__/fixtures';
import { useRouteDetailHydration } from '../useAppDetailHydration';

function open(routeItemId: string, more: Partial<Parameters<typeof useRouteDetailHydration>[0]> = {}) {
  const args = {
    currentUser: { id: 'u' }, canViewAdmin: true, features: { discover: true, collections: [] }, routeKind: 'title', routeItemId,
    routeSeason: undefined, resolvedItem: null, libraryLoaded: true, downloadsLoaded: true,
    hydratedDetailRef: { current: null }, loadItemDetail: vi.fn(async () => null),
    setOpenedExternalItem: vi.fn(), replaceRoute: vi.fn(), notify: vi.fn(), ...more,
  } as unknown as Parameters<typeof useRouteDetailHydration>[0];
  renderHook(() => useRouteDetailHydration(args));
  return args;
}

describe('the address of a card', () => {
  afterEach(() => vi.restoreAllMocks());

  it('opens an entry that is not in the library', async () => {
    const card = { ...createItem({ entryId: 7, title: 'Paper Fox' }), related: [] };
    vi.spyOn(libraryApi, 'getAnimeCard').mockResolvedValue(card as never);
    const { setOpenedExternalItem } = open('al-7');
    await waitFor(() =>
      expect(setOpenedExternalItem).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'al-7', entryId: 7, libraryStatus: 'discover', inWatchlist: false })
      )
    );
  });

  it('takes the place of the old one, without the season', () => {
    const resolvedItem = createItem({ id: 'al-2', entryId: 2, jellyfinId: 's' });
    const { replaceRoute } = open('jf-s', { resolvedItem, routeSeason: 2 });
    expect(replaceRoute).toHaveBeenCalledWith({ kind: 'title', itemId: 'al-2', season: undefined });
  });
});
