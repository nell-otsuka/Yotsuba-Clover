import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  signOut: vi.fn<() => Promise<boolean>>(),
  leave: vi.fn(),
  clearReloadTimers: vi.fn(),
  setOpenedExternalItem: vi.fn(),
  replaceRoute: vi.fn(),
  closeAll: vi.fn(),
}));

vi.mock('../useToasts', () => ({
  useToasts: () => ({ toasts: [], notify: vi.fn(), dismiss: vi.fn() }),
}));
vi.mock('../useDesktopUpdate', () => ({
  useDesktopUpdate: () => ({ status: 'idle' }),
}));
vi.mock('../useRouter', () => ({
  useRouter: () => ({ route: { kind: 'home' }, replaceRoute: mocks.replaceRoute }),
}));
vi.mock('../useAppModals', () => ({
  useAppModals: () => ({
    collectionsItem: null,
    setOpenedExternalItem: mocks.setOpenedExternalItem,
    closeAll: mocks.closeAll,
  }),
}));
vi.mock('../useAppData', () => ({
  useAppData: () => ({
    accounts: {
      currentUser: { id: 'u1', detailBackdrop: false },
      isAdmin: false,
      host: { setupDone: true },
      login: vi.fn(),
      signOut: mocks.signOut,
    },
    features: { subtitleLanguage: { codes: ['en'] }, collections: [{ id: 'home', name: 'Home' }] },
    system: { freeSpaceGB: 100, totalSpaceGB: 200 },
    sync: { leave: mocks.leave },
    clearReloadTimers: mocks.clearReloadTimers,
  }),
}));
vi.mock('../useAppNavigation', () => ({
  useAppNavigation: () => ({
    watchingItem: null,
    selectedItem: null,
    canonicalizedRef: { current: false },
    openSettingsAt: vi.fn(),
  }),
}));
vi.mock('../useExternalPlayers', () => ({
  useExternalPlayers: () => ({}),
}));
vi.mock('../useAppWatchActions', () => ({
  useAppWatchActions: () => ({}),
}));
vi.mock('../appItemActions', () => ({
  buildAppItemActions: () => ({}),
}));

import { useAppController } from '../useAppController';

describe('useAppController handleSignOut', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('keeps Syncplay connected and does not navigate away when signOut fails', async () => {
    mocks.signOut.mockResolvedValueOnce(false);
    const { result } = renderHook(() => useAppController());

    await act(async () => {
      await result.current.handleSignOut();
    });

    expect(mocks.signOut).toHaveBeenCalledTimes(1);
    expect(mocks.leave).not.toHaveBeenCalled();
    expect(mocks.clearReloadTimers).not.toHaveBeenCalled();
    expect(mocks.setOpenedExternalItem).not.toHaveBeenCalled();
    expect(mocks.replaceRoute).not.toHaveBeenCalled();
  });

  it('tears down Syncplay and navigates home when signOut succeeds', async () => {
    mocks.signOut.mockResolvedValueOnce(true);
    const { result } = renderHook(() => useAppController());

    await act(async () => {
      await result.current.handleSignOut();
    });

    expect(mocks.signOut).toHaveBeenCalledTimes(1);
    expect(mocks.clearReloadTimers).toHaveBeenCalledTimes(1);
    expect(mocks.leave).toHaveBeenCalledTimes(1);
    expect(mocks.setOpenedExternalItem).toHaveBeenCalledWith(null);
    expect(mocks.replaceRoute).toHaveBeenCalledTimes(1);
  });
});
