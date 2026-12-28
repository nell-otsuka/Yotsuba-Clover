import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { scheduleApi, systemApi } from '../../api/arrApi';
import { authApi } from '../../api/authApi';
import { downloadsApi } from '../../api/downloadsApi';
import { libraryApi } from '../../api/libraryApi';
import type { MediaItem, UserAccount } from '../../types';
import { FULL_HOST } from '../../utils/features';
import { createItem } from '../../utils/__tests__/fixtures';
import { useAccounts } from '../useAccounts';
import type { AppDataState } from '../useAppData';
import { useAppModals } from '../useAppModals';
import { useResolvedRouteState } from '../useAppRouteState';
import { useLibrary } from '../useLibrary';
import { useSystemState } from '../useSystemState';
import { createDeferred, createUser } from './watchFixtures';

/** What was started for one account must not show up for the next one. */
describe('switching the account', () => {
  afterEach(() => vi.restoreAllMocks());

  const mika = createUser({ id: 'mika', role: 'admin' });
  const other = createUser({ id: 'other', role: 'admin' });

  async function renderLibrary() {
    const item = createItem({ id: 'jf-1', jellyfinId: '1' });
    const getLibrary = vi.spyOn(libraryApi, 'getLibrary').mockImplementation(async () => ({ items: [{ ...item }] }));
    vi.spyOn(scheduleApi, 'getCalendar').mockResolvedValue({ events: [], isComplete: true });
    const notify = vi.fn();
    const categories = FULL_HOST.categories;
    const view = renderHook(
      ({ user }: { user: UserAccount }) => useLibrary({ notify, currentUser: user, categories }),
      { initialProps: { user: mika } }
    );
    await waitFor(() => expect(view.result.current.items).toHaveLength(1));
    return { ...view, notify, item, getLibrary };
  }

  it.each([
    ['toggleInCatalog', libraryApi, 'addToCatalog'],
    ['deleteTitle', downloadsApi, 'deleteFiles'],
    ['leaveContinueWatching', libraryApi, 'leaveContinueWatching'],
  ] as const)('drops a late answer to %s', async (action, api, method) => {
    const { result, rerender, notify, item, getLibrary } = await renderLibrary();
    const late = createDeferred<never>();
    vi.spyOn(api, method as never).mockReturnValue(late.promise as never);
    act(() => void result.current[action](item));
    rerender({ user: other });
    await waitFor(() => expect(getLibrary).toHaveBeenCalledTimes(2));
    await act(async () => {});
    const shown = result.current.items;
    await act(async () => late.reject(new Error('No answer')));
    expect(result.current.items).toEqual(shown);
    expect(notify).not.toHaveBeenCalled();
  });

  it('drops a late answer to a rewatch', async () => {
    const { result, rerender, notify, item } = await renderLibrary();
    const late = createDeferred<never>();
    vi.spyOn(libraryApi, 'startRewatch').mockReturnValue(late.promise);
    let changed: Promise<MediaItem | null> = Promise.resolve(null);
    act(() => void (changed = result.current.changeRewatch(item, [1])));
    rerender({ user: other });
    await act(async () => late.reject(new Error('No answer')));
    expect(await changed).toBeNull();
    expect(notify).not.toHaveBeenCalled();
  });

  it('is free for the next admin while a scan for the last one still runs', async () => {
    vi.spyOn(systemApi, 'getStatus').mockRejectedValue(new Error('No answer'));
    const scan = createDeferred<{ ok: boolean }>();
    vi.spyOn(systemApi, 'scanJellyfin').mockReturnValue(scan.promise);
    const notify = vi.fn();
    const { result, rerender } = renderHook(({ user }) => useSystemState(notify, user), {
      initialProps: { user: mika },
    });
    act(() => result.current.scanJellyfin());
    expect(result.current.busyAction).toBe('scan');
    rerender({ user: other });
    expect(result.current.busyAction).toBeNull();
    await act(async () => scan.resolve({ ok: true }));
    expect(notify).not.toHaveBeenCalled();
  });

  it('does not list accounts after signing out', async () => {
    vi.spyOn(authApi, 'getMe').mockResolvedValue({ user: null } as never);
    vi.spyOn(authApi, 'login').mockResolvedValue({ user: mika } as never);
    vi.spyOn(authApi, 'logout').mockResolvedValue({ ok: true } as never);
    const users = createDeferred<{ users: UserAccount[] }>();
    vi.spyOn(authApi, 'listUsers').mockReturnValue(users.promise);
    const notify = vi.fn();
    const { result } = renderHook(() => useAccounts(notify));
    await waitFor(() => expect(result.current.authLoading).toBe(false));
    await act(async () => void result.current.login('mika', 'secret'));
    await act(() => result.current.signOut());
    await act(async () => users.resolve({ users: [mika, other] }));
    expect(result.current.accounts).toEqual([]);
  });

  it('does not tell the next person what an admin did', async () => {
    vi.spyOn(authApi, 'getMe').mockResolvedValue({ user: mika } as never);
    vi.spyOn(authApi, 'listUsers').mockResolvedValue({ users: [mika] });
    vi.spyOn(authApi, 'logout').mockResolvedValue({ ok: true } as never);
    const created = createDeferred<{ user: UserAccount }>();
    vi.spyOn(authApi, 'createUser').mockReturnValue(created.promise);
    const notify = vi.fn();
    const { result } = renderHook(() => useAccounts(notify));
    await waitFor(() => expect(result.current.accounts).toHaveLength(1));
    act(() => void result.current.createUser('other', 'secret'));
    await act(() => result.current.signOut());
    await act(async () => created.resolve({ user: other }));
    expect(result.current.accounts).toEqual([]);
    expect(notify).not.toHaveBeenCalled();
  });

  it('closes every window', () => {
    const { result } = renderHook(() => useAppModals());
    act(() => {
      result.current.setSearchOpen(true);
      result.current.setArtworkItem(createItem());
      result.current.setOpenedExternalItem(createItem());
      result.current.setServiceToOpen('jellyfin');
    });
    act(() => result.current.closeAll());
    expect(result.current).toMatchObject({
      searchOpen: false, artworkItem: null, openedExternalItem: null, serviceToOpen: null,
    });
  });

  it('forgets the title that was open', () => {
    const item = createItem({ id: 'jf-1' });
    const dataOf = (user: UserAccount | null, items: MediaItem[]) =>
      ({
        items,
        allVisibleItems: items,
        downloads: { downloads: [] },
        features: { collections: [] },
        accounts: { currentUser: user },
      }) as unknown as AppDataState;
    const modals = { openedExternalItem: null } as ReturnType<typeof useAppModals>;
    const openedItemRef = { current: null };
    // Jellyfin gives a title another id when its files are replaced
    const swapped = [{ ...item, id: 'jf-2' }];
    const { result, rerender } = renderHook(
      ({ data }) =>
        useResolvedRouteState({ kind: 'title', itemId: 'jf-1' }, 'jf-1', data, modals, openedItemRef),
      { initialProps: { data: dataOf(mika, [item]) } }
    );
    rerender({ data: dataOf(mika, swapped) });
    expect(result.current.selectedItem?.id).toBe('jf-2');
    rerender({ data: dataOf(other, swapped) });
    expect(result.current.selectedItem).toBeNull();
  });
});
