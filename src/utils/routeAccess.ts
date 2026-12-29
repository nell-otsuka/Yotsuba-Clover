import type { Download, MediaItem } from '../types';
import { findByAddress } from './cards';
import { attachDownloads, isRunning, isSameTitle } from './downloads';
import type { Features } from './features';
import type { AppRoute, SettingsSectionId } from './routeParser';

const ADMIN_SECTIONS = new Set<SettingsSectionId>(['users', 'services', 'library', 'downloads']);

function isFeatureEnabled(route: AppRoute, features: Features): boolean {
  switch (route.kind) {
    case 'discover':
      return features.discover;
    case 'downloads':
      return features.downloads;
    case 'schedule':
      return features.schedule;
    case 'collection':
      return features.collections.some((c) => c.id === route.id);
    case 'settings':
      if (route.section === 'syncplay') return features.syncplay;
      if (route.section === 'anilist') return features.anilist;
      return true;
    default:
      return true;
  }
}

function isAdminOnlyRoute(route: AppRoute): boolean {
  if (route.kind === 'discover' || route.kind === 'downloads' || route.kind === 'system') {
    return true;
  }
  return route.kind === 'settings' && ADMIN_SECTIONS.has(route.section);
}

export function canAccessRoute(
  route: AppRoute,
  canViewAdmin: boolean,
  features: Features
): boolean {
  if (!isFeatureEnabled(route, features)) return false;
  if (canViewAdmin) return true;
  return !isAdminOnlyRoute(route);
}

interface ResolveItemParams {
  routeKind: string;
  routeItemId: string | null;
  /** Which episode the address names. */
  place?: { season?: number | 'all'; episode?: number };
  items: MediaItem[];
  allVisibleItems: MediaItem[];
  downloads: Download[];
  openedExternalItem: MediaItem | null;
  pinnedTitle: { routeItemId: string; item: MediaItem } | null;
}

function findExternalMatch(
  { openedExternalItem, place }: ResolveItemParams,
  routeItemId: string,
  fromVisible: MediaItem | undefined
): MediaItem | null {
  if (!openedExternalItem) return null;
  const isMatch =
    Boolean(findByAddress([openedExternalItem], routeItemId, place)) ||
    Boolean(fromVisible && isSameTitle(openedExternalItem, fromVisible));
  return isMatch ? openedExternalItem : null;
}

function resolvePinnedSwap(params: ResolveItemParams, routeItemId: string): MediaItem | null {
  const { routeKind, pinnedTitle, items, allVisibleItems, downloads } = params;
  // Keep the detail view stable if Jellyfin swaps the item ID during a Replace Release
  if (
    routeKind !== 'title' ||
    pinnedTitle?.routeItemId !== routeItemId ||
    pinnedTitle.item.tmdbId <= 0
  ) {
    return null;
  }
  const swapped =
    items.find((i) => isSameTitle(i, pinnedTitle.item)) ||
    allVisibleItems.find((i) => isSameTitle(i, pinnedTitle.item));
  if (swapped) return swapped;
  return downloads.some((d) => isRunning(d) && isSameTitle(d, pinnedTitle.item))
    ? attachDownloads([pinnedTitle.item], downloads)[0]
    : null;
}

export function resolveRouteItem(params: ResolveItemParams): MediaItem | null {
  const { routeItemId, items, allVisibleItems, downloads, openedExternalItem, place } = params;
  if (!routeItemId) return null;
  const fromLibrary =
    findByAddress(items, routeItemId, place) ||
    (openedExternalItem?.id === routeItemId
      ? items.find((i) => isSameTitle(i, openedExternalItem))
      : undefined);
  if (fromLibrary) return fromLibrary;

  const fromVisible = findByAddress(allVisibleItems, routeItemId, place);
  const externalMatch = findExternalMatch(params, routeItemId, fromVisible);
  if (externalMatch && (!fromVisible || fromVisible.id.startsWith('download-'))) {
    return attachDownloads([externalMatch], downloads)[0];
  }
  if (fromVisible) return fromVisible;

  const swapped = resolvePinnedSwap(params, routeItemId);
  if (swapped) return swapped;

  return externalMatch ? attachDownloads([externalMatch], downloads)[0] : null;
}
