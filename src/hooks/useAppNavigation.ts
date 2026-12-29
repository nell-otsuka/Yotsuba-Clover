import type { MutableRefObject } from 'react';
import { useCallback, useEffect, useRef } from 'react';
import type { ServiceId } from '../api/settingsApi';
import type { MediaItem, NavTab } from '../types';
import { findTitle, readTitleKey } from '../utils/animeCards';
import { restoreScroll } from '../utils/restoreScroll';
import type { AppRoute, SettingsSectionId } from '../utils/routes';
import { canAccessRoute, homeRoute, isEditableElement, routeForTab } from '../utils/routes';
import { findTitleKey } from './useAnimeCards';
import type { AppDataState } from './useAppData';
import { detailHydrationKey, useRouteDetailHydration } from './useAppDetailHydration';
import type { AppModalsState } from './useAppModals';
import { computeWaitingForRouteItem, useResolvedRouteState } from './useAppRouteState';
import { hasEscapeHandlers } from './useEscapeKey';
import { usePatience } from './usePatience';
import type { useRouter } from './useRouter';
import type { NotifyFn } from './useToasts';

export type AppRouterState = ReturnType<typeof useRouter>;

interface RouteGuardArgs {
  data: AppDataState;
  router: AppRouterState;
  needsSetup: boolean;
  canonicalizedRef: MutableRefObject<boolean>;
  notify: NotifyFn;
}

function useRouteGuards({ data, router, needsSetup, canonicalizedRef, notify }: RouteGuardArgs) {
  const { currentUser, canViewAdmin } = data.accounts;
  const { features } = data;
  const { route, consumeFirstAddress, replaceRoute } = router;

  useEffect(() => {
    if (!currentUser || needsSetup || canonicalizedRef.current) return;
    canonicalizedRef.current = true;
    const { isCanonical, isUnknown } = consumeFirstAddress();
    const isStartPage = route.kind === 'collection' && !route.id;
    const canAccess = canAccessRoute(route, canViewAdmin, features);
    if (isUnknown || (!isStartPage && !canAccess)) {
      notify('This Page Is Not Available', 'Here is the start page instead', 'warning');
    }
    if (!canAccess) replaceRoute(homeRoute(features), { scrollTop: true });
    else if (!isCanonical) replaceRoute(route);
  }, [
    currentUser, needsSetup, canViewAdmin, features, route,
    consumeFirstAddress, replaceRoute, notify, canonicalizedRef,
  ]);

  useEffect(() => {
    if (!currentUser || needsSetup) return;
    if (!canAccessRoute(route, canViewAdmin, features)) {
      replaceRoute(homeRoute(features), { scrollTop: true });
    }
  }, [currentUser, needsSetup, canViewAdmin, features, route, replaceRoute]);
}

interface ShortcutArgs {
  modals: AppModalsState;
  watchingItem: MediaItem | null;
  selectedItem: MediaItem | null;
  leaveTitle: () => void;
  goUpTo: AppRouterState['goUpTo'];
}

function useGlobalShortcuts({ modals, watchingItem, selectedItem, leaveTitle, goUpTo }: ShortcutArgs) {
  const { confirmRequest, setSearchOpen } = modals;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (!confirmRequest) setSearchOpen((prev) => !prev);
        return;
      }
      if (e.key !== 'Escape') return;
      if (hasEscapeHandlers() || isEditableElement(document.activeElement)) return;
      if (watchingItem) goUpTo({ kind: 'title', itemId: watchingItem.id });
      else if (selectedItem) leaveTitle();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [confirmRequest, setSearchOpen, watchingItem, selectedItem, leaveTitle, goUpTo]);
}

function useScrollRestoration(
  isSignedIn: boolean,
  route: AppRoute,
  readyForScroll: boolean,
  consumePendingScroll: AppRouterState['consumePendingScroll']
) {
  useEffect(() => {
    if (!isSignedIn || !readyForScroll) return;
    const savedY = consumePendingScroll();
    if (savedY === null) return;
    return restoreScroll(savedY);
  }, [isSignedIn, route, readyForScroll, consumePendingScroll]);
}

function buildRouteActions(
  data: AppDataState,
  modals: AppModalsState,
  router: AppRouterState,
  hydratedDetailRef: MutableRefObject<string | null>,
  notify: NotifyFn
) {
  const primeItemDetail = (item: MediaItem) => {
    hydratedDetailRef.current = detailHydrationKey(item.id, item);
    void data.library.loadItemDetail(item);
  };
  const openTab = (tab: NavTab) => {
    modals.setOpenedExternalItem(null);
    router.pushRoute(routeForTab(tab));
  };
  const openSettingsAt = (section: SettingsSectionId, service: ServiceId | null = null) => {
    modals.setServiceToOpen(service);
    modals.setOpenedExternalItem(null);
    router.pushRoute({ kind: 'settings', section });
  };
  const openTitle = (key: string) => {
    const own = findTitle(data.items, key);
    if (own) openItem(own);
    else {
      modals.setOpenedExternalItem(null);
      router.pushRoute({ kind: 'title', itemId: readTitleKey(key).itemId });
    }
  };
  const openUnlinked = async (card: MediaItem) => {
    const address = window.location.href;
    try {
      const key = await findTitleKey(card);
      if (!key) notify('This Anime Cannot Be Opened Yet', 'TMDB does not know it yet', 'warning');
      else if (address === window.location.href) openTitle(key);
    } catch {
      notify('Could Not Open This Title', 'Try again in a moment', 'warning');
    }
  };
  const openItem = (item: MediaItem) => {
    if (item.anilist) {
      if (item.anilist.titleKey) openTitle(item.anilist.titleKey);
      else void openUnlinked(item);
      return;
    }
    modals.setOpenedExternalItem(item);
    primeItemDetail(item);
    router.pushRoute({ kind: 'title', itemId: item.id });
  };
  const openUnknown =
    data.accounts.canViewAdmin && data.features.discover
      ? (mediaId: string) => router.pushRoute({ kind: 'title', itemId: mediaId })
      : undefined;
  return { primeItemDetail, openTab, openSettingsAt, openItem, openUnknown };
}

function isScrollReady(
  route: AppRoute,
  libraryLoaded: boolean,
  selectedItem: MediaItem | null,
  watchingItem: MediaItem | null
): boolean {
  if (route.kind === 'collection') return libraryLoaded;
  if (route.kind === 'title') return Boolean(selectedItem);
  if (route.kind === 'watch') return Boolean(watchingItem);
  return true;
}

interface UseAppNavigationArgs {
  data: AppDataState;
  modals: AppModalsState;
  router: AppRouterState;
  openedItemRef: MutableRefObject<MediaItem | null>;
  needsSetup: boolean;
  notify: NotifyFn;
}

/** Resolves the active route item, manages route guards, hydration, scroll restoration, and shortcuts. */
export function useAppNavigation({
  data,
  modals,
  router,
  openedItemRef,
  needsSetup,
  notify,
}: UseAppNavigationArgs) {
  const { route, replaceRoute, goBackOr, goUpTo, consumePendingScroll } = router;
  const hydratedDetailRef = useRef<string | null>(null);
  const canonicalizedRef = useRef(false);
  const routeItemId = route.kind === 'title' || route.kind === 'watch' ? route.itemId : null;
  const isPatient = usePatience(routeItemId ?? '');
  const state = useResolvedRouteState(route, routeItemId, data, modals, openedItemRef);

  useRouteGuards({ data, router, needsSetup, canonicalizedRef, notify });
  const resolvingTitleId = useRouteDetailHydration({
    currentUser: data.accounts.currentUser,
    canViewAdmin: data.accounts.canViewAdmin,
    features: data.features,
    routeKind: route.kind,
    routeItemId,
    routeSeason: route.kind === 'title' ? route.season : undefined,
    resolvedItem: state.resolvedItem,
    libraryLoaded: data.library.libraryLoaded,
    downloadsLoaded: data.downloads.isLoaded,
    hydratedDetailRef,
    loadItemDetail: data.library.loadItemDetail,
    setOpenedExternalItem: modals.setOpenedExternalItem,
    replaceRoute,
    notify,
  });

  const readyForScroll = isScrollReady(
    route,
    data.library.libraryLoaded,
    state.selectedItem,
    state.watchingItem
  );
  useScrollRestoration(Boolean(data.accounts.currentUser), route, readyForScroll, consumePendingScroll);

  const { setMobileNavOpen } = modals;
  useEffect(() => {
    setMobileNavOpen(false);
  }, [route.kind, setMobileNavOpen]);

  const leaveTitle = useCallback(() => {
    if (route.kind === 'title' && route.season !== undefined) {
      goUpTo({ kind: 'title', itemId: route.itemId });
    } else {
      goBackOr(state.itemHome);
    }
  }, [route, goUpTo, goBackOr, state.itemHome]);

  useGlobalShortcuts({
    modals,
    watchingItem: state.watchingItem,
    selectedItem: state.selectedItem,
    leaveTitle,
    goUpTo,
  });

  const actions = buildRouteActions(data, modals, router, hydratedDetailRef, notify);
  const waitingForRouteItem = computeWaitingForRouteItem(
    route, routeItemId, state.resolvedItem, isPatient, data, resolvingTitleId
  );

  return {
    selectedItem: state.selectedItem,
    watchingItem: state.watchingItem,
    openedCollection: state.openedCollection,
    activeTab: state.activeTab,
    waitingForRouteItem,
    canonicalizedRef,
    leaveTitle,
    ...actions,
  };
}

export type AppNavigationState = ReturnType<typeof useAppNavigation>;
