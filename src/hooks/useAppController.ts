import { useEffect, useRef } from 'react';
import type { MediaItem } from '../types';
import { homeRoute } from '../utils/routes';
import { storagePressureTone } from '../utils/storage';
import { useAppData } from './useAppData';
import { buildAppItemActions } from './appItemActions';
import { useAppModals } from './useAppModals';
import { useAppNavigation } from './useAppNavigation';
import { useAppWatchActions } from './useAppWatchActions';
import { useDesktopUpdate } from './useDesktopUpdate';
import { useExternalPlayers } from './useExternalPlayers';
import { useRouter } from './useRouter';
import { useToasts } from './useToasts';

/** Composes top-level application state, navigation, playback, modals, and actions. */
export function useAppController() {
  const { toasts, notify, dismiss } = useToasts();
  const desktopUpdate = useDesktopUpdate(notify);
  const router = useRouter();
  const modals = useAppModals();
  const openedItemRef = useRef<MediaItem | null>(null);

  const data = useAppData({
    notify,
    routeKind: router.route.kind,
    hasCollectionsItem: modals.collectionsItem !== null,
    setOpenedExternalItem: modals.setOpenedExternalItem,
    openedItemRef,
  });

  const userId = data.accounts.currentUser?.id ?? null;
  const { closeAll } = modals;
  useEffect(() => closeAll, [userId, closeAll]);

  const needsSetup = data.accounts.isAdmin && !data.accounts.host.setupDone;
  const nav = useAppNavigation({ data, modals, router, openedItemRef, needsSetup, notify });
  const external = useExternalPlayers(
    notify,
    data.accounts.currentUser,
    data.features.subtitleLanguage.codes.join(','),
    () => nav.openSettingsAt('desktop')
  );
  const watch = useAppWatchActions({ data, nav, modals, external, router, notify });
  const itemActions = buildAppItemActions({ data, modals, watch, notify });

  const isDiskNearlyFull =
    storagePressureTone(data.system.freeSpaceGB, data.system.totalSpaceGB) === 'critical';
  const detailBackdropUrl =
    !nav.watchingItem && nav.selectedItem && data.accounts.currentUser?.detailBackdrop
      ? nav.selectedItem.backdrop
      : null;

  const handleLogin = async (username: string, password: string) => {
    nav.canonicalizedRef.current = false;
    return data.accounts.login(username, password);
  };

  const handleSignOut = async () => {
    const ok = await data.accounts.signOut();
    if (!ok) return;
    data.clearReloadTimers();
    data.sync.leave();
    modals.setOpenedExternalItem(null);
    router.replaceRoute(homeRoute(data.features), { scrollTop: true });
  };

  return {
    toasts,
    notify,
    dismiss,
    desktopUpdate,
    router,
    modals,
    data,
    nav,
    external,
    watch,
    itemActions,
    needsSetup,
    isDiskNearlyFull,
    detailBackdropUrl,
    handleLogin,
    handleSignOut,
  };
}

export type AppController = ReturnType<typeof useAppController>;
