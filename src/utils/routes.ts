import type {
  DiscoverSortMode,
  DiscoverStatusFilter,
  ListStatusFilter,
  SortDirection,
} from '../api/arrApi';
import type { CategoryTab, Download, MediaItem, NavTab } from '../types';
import { LIST_STATUSES } from './anilist';
import type { Features } from './features';
import { attachDownloads, isRunning, isSameTitle } from './downloads';
import { isMovieFormat } from './format';
import {
  defaultCollectionSortDir,
  defaultDiscoverSortDir,
  DiscoverLibraryFilter,
  LibrarySortMode,
  LibraryStatusFilter,
  MediaFilters,
  NO_FILTERS,
} from './mediaFilters';
import { parseSeasonFilter } from './releaseSeasons';

export type SettingsSectionId =
  | 'profile'
  | 'playback'
  | 'syncplay'
  | 'anilist'
  | 'desktop'
  | 'users'
  | 'services'
  | 'library'
  | 'downloads';

export type DiscoverTab = 'all' | CategoryTab;

export interface CollectionQuery extends MediaFilters {
  status: LibraryStatusFilter;
  sort: LibrarySortMode;
  dir: SortDirection;
  page: number;
}

export interface DiscoverQuery extends MediaFilters {
  tab: DiscoverTab;
  sort: DiscoverSortMode;
  dir: SortDirection;
  q: string;
  library: DiscoverLibraryFilter;
  page: number;
}

export type AppRoute =
  /** An empty id is the start page, before it is known which collection comes first. */
  | { kind: 'collection'; id: string; query: CollectionQuery }
  | { kind: 'discover'; query: DiscoverQuery }
  | { kind: 'schedule'; collection?: string }
  | { kind: 'downloads' }
  | { kind: 'system'; tab?: 'storage' }
  | { kind: 'settings'; section: SettingsSectionId }
  /** With the page of one season, or of every episode in the order they came out. */
  | { kind: 'title'; itemId: string; season?: number | 'all' }
  | { kind: 'watch'; itemId: string; season?: number; episode?: number };

export interface ParsedRoute {
  route: AppRoute;
  canonical: boolean;
  /** The address belongs to no page. */
  isUnknown?: boolean;
}

export const DEFAULT_COLLECTION_QUERY: CollectionQuery = {
  status: 'all',
  ...NO_FILTERS,
  sort: 'added',
  dir: 'desc',
  page: 1,
};

export const DEFAULT_DISCOVER_QUERY: DiscoverQuery = {
  tab: 'all',
  ...NO_FILTERS,
  sort: 'newest',
  dir: 'desc',
  q: '',
  library: 'all',
  page: 1,
};

export const DEFAULT_ROUTE: AppRoute = {
  kind: 'collection',
  id: '',
  query: DEFAULT_COLLECTION_QUERY,
};

const VALID_SETTINGS_SECTIONS = new Set<SettingsSectionId>([
  'profile',
  'playback',
  'syncplay',
  'anilist',
  'desktop',
  'users',
  'services',
  'library',
  'downloads',
]);

/** Where the sections of older versions went. */
const MOVED_SECTIONS: Record<string, SettingsSectionId> = {
  collections: 'library',
  general: 'downloads',
};

const ADMIN_SECTIONS = new Set<SettingsSectionId>(['users', 'services', 'library', 'downloads']);

/** The collections every host starts with, from before there were others. */
const SHORT_ADDRESSES = new Set(['', 'anime', 'movies', 'tv']);

function parsePositiveInt(raw: string | null): number | undefined {
  if (!raw || !/^\d+$/.test(raw)) return undefined;
  const n = Number.parseInt(raw, 10);
  return Number.isSafeInteger(n) && n >= 1 ? n : undefined;
}

function parseNonNegativeInt(raw: string | null): number | undefined {
  if (!raw || !/^\d+$/.test(raw)) return undefined;
  const n = Number.parseInt(raw, 10);
  return Number.isSafeInteger(n) && n >= 0 ? n : undefined;
}

function safeDecode(segment: string): string | null {
  try {
    const decoded = decodeURIComponent(segment).trim();
    return decoded.length > 0 ? decoded : null;
  } catch {
    return null;
  }
}

function parseReleaseStatus(raw: string | null): DiscoverStatusFilter {
  return raw === 'upcoming' || raw === 'releasing' || raw === 'finished' ? raw : 'all';
}

/** Lowercase in the address, like the other filters. */
function parseListStatus(raw: string | null): ListStatusFilter {
  return LIST_STATUSES.find((status) => status.toLowerCase() === raw) ?? 'all';
}

function parseCollectionQuery(params: URLSearchParams): CollectionQuery {
  const statusRaw = params.get('status');
  const status: LibraryStatusFilter =
    statusRaw === 'ready' || statusRaw === 'saved' ? statusRaw : 'all';

  const genreRaw = params.get('genre')?.trim();
  const genre = genreRaw && genreRaw.toLowerCase() !== 'all' ? genreRaw : 'All';

  const sortRaw = params.get('sort');
  const sort: LibrarySortMode =
    sortRaw === 'rating' || sortRaw === 'year' || sortRaw === 'title' || sortRaw === 'size'
      ? sortRaw
      : 'added';

  const dirRaw = params.get('dir');
  const dir: SortDirection =
    dirRaw === 'asc' || dirRaw === 'desc' ? dirRaw : defaultCollectionSortDir(sort);

  const page = parsePositiveInt(params.get('page')) ?? 1;

  const season = parseSeasonFilter(params.get('season'));
  const release = parseReleaseStatus(params.get('release'));
  const list = parseListStatus(params.get('list'));

  return { status, genre, season, release, list, sort, dir, page };
}

function parseDiscoverQuery(params: URLSearchParams): DiscoverQuery {
  const tabRaw = params.get('tab');
  const tab: DiscoverTab =
    tabRaw === 'anime' || tabRaw === 'movies' || tabRaw === 'tv' ? tabRaw : 'all';

  const genreRaw = params.get('genre')?.trim();
  const genre = genreRaw && genreRaw.toLowerCase() !== 'all' ? genreRaw : 'All';

  const sortRaw = params.get('sort');
  const sort: DiscoverSortMode = sortRaw === 'popular' || sortRaw === 'rating' ? sortRaw : 'newest';
  const release = parseReleaseStatus(params.get('release') ?? params.get('status'));
  const season = parseSeasonFilter(params.get('season'));
  const list = parseListStatus(params.get('list'));
  const dirRaw = params.get('dir');
  const dir: SortDirection =
    dirRaw === 'asc' || dirRaw === 'desc' ? dirRaw : defaultDiscoverSortDir(sort, release);
  const q = params.get('q') || '';
  const libraryRaw = params.get('library');
  const library: DiscoverLibraryFilter =
    libraryRaw === 'not-in-library' || libraryRaw === 'in-library'
      ? libraryRaw
      : params.get('hideInLibrary') === '1'
        ? 'not-in-library'
        : 'all';
  const page = parsePositiveInt(params.get('page')) ?? 1;

  return { tab, genre, season, release, list, sort, dir, q, library, page };
}

export function formatRoute(route: AppRoute): string {
  switch (route.kind) {
    case 'collection': {
      const params = new URLSearchParams();
      if (route.query.status !== 'all') params.set('status', route.query.status);
      if (route.query.genre && route.query.genre !== 'All') params.set('genre', route.query.genre);
      if (route.query.season !== 'all') params.set('season', route.query.season);
      if (route.query.release !== 'all') params.set('release', route.query.release);
      if (route.query.list !== 'all') params.set('list', route.query.list.toLowerCase());
      if (route.query.sort !== 'added') params.set('sort', route.query.sort);
      if (route.query.dir !== defaultCollectionSortDir(route.query.sort)) {
        params.set('dir', route.query.dir);
      }
      if (route.query.page > 1) params.set('page', String(route.query.page));
      const qs = params.toString();
      const path = SHORT_ADDRESSES.has(route.id) ? `/${route.id}` : `/collection/${route.id}`;
      return qs ? `${path}?${qs}` : path;
    }
    case 'discover': {
      const params = new URLSearchParams();
      if (route.query.tab !== 'all') params.set('tab', route.query.tab);
      if (route.query.genre && route.query.genre !== 'All') params.set('genre', route.query.genre);
      if (route.query.season !== 'all') params.set('season', route.query.season);
      if (route.query.release !== 'all') params.set('release', route.query.release);
      if (route.query.list !== 'all') params.set('list', route.query.list.toLowerCase());
      if (route.query.sort !== 'newest') params.set('sort', route.query.sort);
      if (route.query.dir !== defaultDiscoverSortDir(route.query.sort, route.query.release)) {
        params.set('dir', route.query.dir);
      }
      if (route.query.q) params.set('q', route.query.q);
      if (route.query.library !== 'all') params.set('library', route.query.library);
      if (route.query.page > 1) params.set('page', String(route.query.page));
      const qs = params.toString();
      return qs ? `/discover?${qs}` : '/discover';
    }
    case 'schedule':
      return route.collection
        ? `/schedule/${encodeURIComponent(route.collection)}`
        : '/schedule';
    case 'downloads':
      return '/downloads';
    case 'system':
      return route.tab === 'storage' ? '/system/storage' : '/system';
    case 'settings':
      return `/settings/${route.section}`;
    case 'title': {
      const base = `/title/${encodeURIComponent(route.itemId)}`;
      return route.season === undefined ? base : `${base}?s=${route.season}`;
    }
    case 'watch': {
      const params = new URLSearchParams();
      if (route.season !== undefined && Number.isInteger(route.season) && route.season >= 0) {
        params.set('s', String(route.season));
      }
      if (route.episode !== undefined && Number.isInteger(route.episode) && route.episode >= 0) {
        params.set('e', String(route.episode));
      }
      const qs = params.toString();
      const base = `/watch/${encodeURIComponent(route.itemId)}`;
      return qs ? `${base}?${qs}` : base;
    }
  }
}

export function parseRoute(pathname: string, search = ''): ParsedRoute {
  const cleanPath = pathname.replace(/\/+$/, '') || '/';
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  const segments = cleanPath === '/' ? [] : cleanPath.slice(1).split('/');
  const fullInput = `${pathname}${search}`;

  const finish = (route: AppRoute): ParsedRoute => ({
    route,
    canonical: formatRoute(route) === fullInput,
  });

  if (segments.length === 0) {
    return {
      route: { kind: 'collection', id: '', query: parseCollectionQuery(params) },
      canonical: false,
    };
  }

  const [first, second, ...rest] = segments;

  if (rest.length === 0) {
    if (SHORT_ADDRESSES.has(first) && !second) {
      return finish({ kind: 'collection', id: first, query: parseCollectionQuery(params) });
    } else if (first === 'collection' && second) {
      const id = safeDecode(second);
      if (id) return finish({ kind: 'collection', id, query: parseCollectionQuery(params) });
    } else if (first === 'discover' && !second) {
      return finish({ kind: 'discover', query: parseDiscoverQuery(params) });
    } else if (first === 'schedule') {
      const collection = second && safeDecode(second);
      return finish({ kind: 'schedule', ...(collection ? { collection } : {}) });
    } else if (first === 'downloads' && !second) {
      return finish({ kind: 'downloads' });
    } else if (first === 'system' && !second) {
      return finish({ kind: 'system' });
    } else if (first === 'system' && second === 'storage') {
      return finish({ kind: 'system', tab: 'storage' });
    } else if (first === 'settings') {
      if (!second) {
        return { route: { kind: 'settings', section: 'profile' }, canonical: false };
      }
      const section = MOVED_SECTIONS[second] ?? (second as SettingsSectionId);
      if (VALID_SETTINGS_SECTIONS.has(section)) {
        return finish({ kind: 'settings', section });
      }
    } else if (first === 'title' && second) {
      const itemId = safeDecode(second);
      if (itemId) {
        const s = params.get('s');
        const season = s === 'all' ? s : parseNonNegativeInt(s);
        return finish({ kind: 'title', itemId, ...(season === undefined ? {} : { season }) });
      }
    } else if (first === 'watch' && second) {
      const itemId = safeDecode(second);
      if (itemId) {
        const season = parseNonNegativeInt(params.get('s'));
        const episode = parseNonNegativeInt(params.get('e'));
        return finish({ kind: 'watch', itemId, season, episode });
      }
    }
  }

  return { route: DEFAULT_ROUTE, canonical: false, isUnknown: true };
}

/** The start page: the first collection. */
export function homeRoute({ collections }: Features): AppRoute {
  return routeForTab(collections[0]?.id ?? '');
}

export function canAccessRoute(
  route: AppRoute,
  canViewAdmin: boolean,
  features: Features
): boolean {
  if (route.kind === 'discover' && !features.discover) return false;
  if (route.kind === 'downloads' && !features.downloads) return false;
  if (route.kind === 'schedule' && !features.schedule) return false;
  if (route.kind === 'settings' && route.section === 'syncplay' && !features.syncplay) return false;
  if (route.kind === 'settings' && route.section === 'anilist' && !features.anilist) return false;
  if (route.kind === 'collection' && !features.collections.some((c) => c.id === route.id)) {
    return false;
  }
  if (canViewAdmin) return true;
  if (route.kind === 'discover' || route.kind === 'downloads' || route.kind === 'system') {
    return false;
  }
  if (route.kind === 'settings' && ADMIN_SECTIONS.has(route.section)) {
    return false;
  }
  return true;
}

export function routeForTab(tab: NavTab): AppRoute {
  switch (tab) {
    case 'discover':
      return { kind: 'discover', query: { ...DEFAULT_DISCOVER_QUERY } };
    case 'schedule':
      return { kind: 'schedule' };
    case 'downloads':
      return { kind: 'downloads' };
    case 'system':
      return { kind: 'system' };
    case 'settings':
      return { kind: 'settings', section: 'profile' };
    default:
      return { kind: 'collection', id: tab, query: { ...DEFAULT_COLLECTION_QUERY } };
  }
}

export function routeToActiveTab(route: AppRoute, itemCollection = ''): NavTab {
  switch (route.kind) {
    case 'collection':
      return route.id;
    case 'discover':
    case 'schedule':
    case 'downloads':
    case 'system':
    case 'settings':
      return route.kind;
    case 'title':
    case 'watch':
      return itemCollection;
  }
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

export function isEditableElement(el: Element | null): boolean {
  if (!el) return false;
  const tag = el.tagName?.toUpperCase();
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  const htmlEl = el as Partial<HTMLElement>;
  if (htmlEl.isContentEditable) return true;
  const attr = typeof el.getAttribute === 'function' ? el.getAttribute('contenteditable') : null;
  return attr === '' || attr === 'true' || attr === 'plaintext-only';
}

export function resolveRouteItem(params: {
  routeKind: string;
  routeItemId: string | null;
  items: MediaItem[];
  allVisibleItems: MediaItem[];
  downloads: Download[];
  openedExternalItem: MediaItem | null;
  pinnedTitle: { routeItemId: string; item: MediaItem } | null;
}): MediaItem | null {
  const {
    routeKind,
    routeItemId,
    items,
    allVisibleItems,
    downloads,
    openedExternalItem,
    pinnedTitle,
  } = params;
  if (!routeItemId) return null;
  const tmdb = parseTmdbItemId(routeItemId);
  const matchTmdb = (i: MediaItem) =>
    Boolean(
      tmdb &&
      i.tmdbId === tmdb.tmdbId &&
      (isMovieFormat(i.format) ? 'movie' : 'tv') === tmdb.mediaType
    );
  const fromLibrary =
    items.find((i) => i.id === routeItemId || matchTmdb(i)) ||
    (openedExternalItem?.id === routeItemId &&
      items.find((i) => isSameTitle(i, openedExternalItem)));
  if (fromLibrary) return fromLibrary;

  const fromVisible = allVisibleItems.find((i) => i.id === routeItemId || matchTmdb(i));
  const externalMatch =
    openedExternalItem &&
    (openedExternalItem.id === routeItemId ||
      matchTmdb(openedExternalItem) ||
      (fromVisible && isSameTitle(openedExternalItem, fromVisible)))
      ? openedExternalItem
      : null;
  if (externalMatch && (!fromVisible || fromVisible.id.startsWith('download-'))) {
    return attachDownloads([externalMatch], downloads)[0];
  }
  if (fromVisible) return fromVisible;

  // Keep the detail view stable if Jellyfin swaps the item ID during a Replace Release
  if (
    routeKind === 'title' &&
    pinnedTitle?.routeItemId === routeItemId &&
    pinnedTitle.item.tmdbId > 0
  ) {
    const swapped =
      items.find((i) => isSameTitle(i, pinnedTitle.item)) ||
      allVisibleItems.find((i) => isSameTitle(i, pinnedTitle.item));
    if (swapped) return swapped;
    if (downloads.some((d) => isRunning(d) && isSameTitle(d, pinnedTitle.item))) {
      return attachDownloads([pinnedTitle.item], downloads)[0];
    }
  }

  return externalMatch ? attachDownloads([externalMatch], downloads)[0] : null;
}
