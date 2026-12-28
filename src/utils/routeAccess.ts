import type { Download, MediaItem } from '../types';
import { attachDownloads, isRunning, isSameTitle } from './downloads';
import type { Features } from './features';
import { isMovieFormat } from './format';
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

export function parseTmdbItemId(
  itemId: string
): { mediaType: 'movie' | 'tv'; tmdbId: number } | null {
  const match = /^tmdb-(movie|tv)-(\d+)$/.exec(itemId);
  if (!match) return null;
  const tmdbId = Number.parseInt(match[2], 10);
  if (!Number.isSafeInteger(tmdbId) || tmdbId <= 0) return null;
  return { mediaType: match[1] as 'movie' | 'tv', tmdbId };
}

interface ResolveItemParams {
  routeKind: string;
  routeItemId: string | null;
  items: MediaItem[];
  allVisibleItems: MediaItem[];
  downloads: Download[];
  openedExternalItem: MediaItem | null;
  pinnedTitle: { routeItemId: string; item: MediaItem } | null;
}

function makeRouteItemMatcher(routeItemId: string): (item: MediaItem) => boolean {
  const tmdb = parseTmdbItemId(routeItemId);
  return (item) =>
    item.id === routeItemId ||
    Boolean(
      tmdb &&
        item.tmdbId === tmdb.tmdbId &&
        (isMovieFormat(item.format) ? 'movie' : 'tv') === tmdb.mediaType
    );
}

function findLibraryMatch(
  items: MediaItem[],
  routeItemId: string,
  matches: (item: MediaItem) => boolean,
  openedExternalItem: MediaItem | null
): MediaItem | undefined {
  return (
    items.find(matches) ||
    (openedExternalItem?.id === routeItemId
      ? items.find((i) => isSameTitle(i, openedExternalItem))
      : undefined)
  );
}

function findExternalMatch(
  openedExternalItem: MediaItem | null,
  matches: (item: MediaItem) => boolean,
  fromVisible: MediaItem | undefined
): MediaItem | null {
  if (!openedExternalItem) return null;
  const isMatch =
    matches(openedExternalItem) ||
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
  const { routeItemId, items, allVisibleItems, downloads, openedExternalItem } = params;
  if (!routeItemId) return null;
  const matches = makeRouteItemMatcher(routeItemId);
  const fromLibrary = findLibraryMatch(items, routeItemId, matches, openedExternalItem);
  if (fromLibrary) return fromLibrary;

  const fromVisible = allVisibleItems.find(matches);
  const externalMatch = findExternalMatch(openedExternalItem, matches, fromVisible);
  if (externalMatch && (!fromVisible || fromVisible.id.startsWith('download-'))) {
    return attachDownloads([externalMatch], downloads)[0];
  }
  if (fromVisible) return fromVisible;

  const swapped = resolvePinnedSwap(params, routeItemId);
  if (swapped) return swapped;

  return externalMatch ? attachDownloads([externalMatch], downloads)[0] : null;
}
