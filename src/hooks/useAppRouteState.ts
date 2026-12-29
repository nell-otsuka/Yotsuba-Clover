import type { MutableRefObject } from 'react';
import { useMemo, useRef } from 'react';
import type { MediaItem } from '../types';
import { findCollection, withGenresOf } from '../utils/collections';
import type { AppRoute } from '../utils/routes';
import { homeRoute, resolveRouteItem, routeForTab, routeToActiveTab } from '../utils/routes';
import type { AppDataState } from './useAppData';
import type { AppModalsState } from './useAppModals';

function isWaitingForResolvedItem(
  route: AppRoute,
  resolvedItem: MediaItem,
  isPatient: boolean
): boolean {
  if (route.kind !== 'title') return false;
  const needsSeason =
    typeof route.season === 'number' && !resolvedItem.isDetailLoaded && !resolvedItem.episodes;
  const needsFacts =
    isPatient && resolvedItem.libraryStatus === 'discover' && !resolvedItem.isDetailLoaded;
  return needsSeason || needsFacts;
}

function isWaitingForMissingItem(
  routeItemId: string,
  data: AppDataState,
  resolvingTitleId: string | null
): boolean {
  if (!data.library.libraryLoaded) return true;
  if (resolvingTitleId === routeItemId) return true;
  const needsDownloads =
    routeItemId.startsWith('download-') && data.accounts.canViewAdmin && data.features.downloads;
  return needsDownloads && !data.downloads.isLoaded;
}

export function computeWaitingForRouteItem(
  route: AppRoute,
  routeItemId: string | null,
  resolvedItem: MediaItem | null,
  isPatient: boolean,
  data: AppDataState,
  resolvingTitleId: string | null
): boolean {
  if (
    route.kind === 'title' &&
    data.accounts.canViewAdmin &&
    data.features.downloads &&
    !data.downloads.isSettled
  ) {
    return true;
  }
  if (resolvedItem) return isWaitingForResolvedItem(route, resolvedItem, isPatient);
  if (routeItemId === null) return false;
  return isWaitingForMissingItem(routeItemId, data, resolvingTitleId);
}

export function useResolvedRouteState(
  route: AppRoute,
  routeItemId: string | null,
  data: AppDataState,
  modals: AppModalsState,
  openedItemRef: MutableRefObject<MediaItem | null>
) {
  const lastOpenedTitleRef = useRef<{ routeItemId: string; item: MediaItem } | null>(null);
  const lastCollectionRef = useRef<string | undefined>(undefined);
  const userId = data.accounts.currentUser?.id ?? null;
  const pinnedForRef = useRef(userId);
  if (pinnedForRef.current !== userId) {
    pinnedForRef.current = userId;
    lastOpenedTitleRef.current = null;
    lastCollectionRef.current = undefined;
  }

  const pinnedTitle = lastOpenedTitleRef.current;
  const resolvedItem = useMemo(
    () =>
      resolveRouteItem({
        routeKind: route.kind,
        routeItemId,
        place: route.kind === 'watch' || route.kind === 'title' ? route : undefined,
        items: data.items,
        allVisibleItems: data.allVisibleItems,
        downloads: data.downloads.downloads,
        openedExternalItem: modals.openedExternalItem,
        pinnedTitle,
      }),
    [
      route,
      routeItemId,
      data.items,
      data.allVisibleItems,
      data.downloads.downloads,
      modals.openedExternalItem,
      pinnedTitle,
    ]
  );

  openedItemRef.current = resolvedItem;
  if (route.kind === 'title' && resolvedItem) {
    if (
      lastOpenedTitleRef.current?.routeItemId !== route.itemId ||
      lastOpenedTitleRef.current?.item !== resolvedItem
    ) {
      lastOpenedTitleRef.current = { routeItemId: route.itemId, item: resolvedItem };
    }
  } else if (route.kind !== 'title') {
    lastOpenedTitleRef.current = null;
  }
  if (route.kind === 'collection') lastCollectionRef.current = route.id;

  const openedCollection = data.features.collections.find(
    (c) => route.kind === 'collection' && c.id === route.id
  );
  const { collections } = data.features;
  const itemCollection = findCollection(resolvedItem, collections, lastCollectionRef.current);
  const shownItem = useMemo(
    () => resolvedItem && withGenresOf(resolvedItem, itemCollection),
    [resolvedItem, itemCollection]
  );

  const itemHome = useMemo(
    () => (itemCollection ? routeForTab(itemCollection.id) : homeRoute(data.features)),
    [itemCollection, data.features]
  );

  return {
    resolvedItem,
    openedCollection,
    selectedItem: route.kind === 'title' ? shownItem : null,
    watchingItem: route.kind === 'watch' ? shownItem : null,
    itemHome,
    activeTab: routeToActiveTab(route, itemCollection?.id),
  };
}
