import {
  DEFAULT_COLLECTION_QUERY,
  formatCollectionQuery,
  formatDiscoverQuery,
  parseCollectionQuery,
  parseDiscoverQuery,
  parseNonNegativeInt,
} from './routeQuery';
import type { CollectionQuery, DiscoverQuery } from './routeQuery';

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

/** The collections every host starts with, from before there were others. */
const SHORT_ADDRESSES = new Set(['', 'anime', 'movies', 'tv']);

function safeDecode(segment: string): string | null {
  try {
    const decoded = decodeURIComponent(segment).trim();
    return decoded.length > 0 ? decoded : null;
  } catch {
    return null;
  }
}

function isNonNegativeInt(value: number | undefined): value is number {
  return value !== undefined && Number.isInteger(value) && value >= 0;
}

function formatWatchRoute(route: Extract<AppRoute, { kind: 'watch' }>): string {
  const params = new URLSearchParams();
  if (isNonNegativeInt(route.season)) params.set('s', String(route.season));
  if (isNonNegativeInt(route.episode)) params.set('e', String(route.episode));
  const qs = params.toString();
  const base = `/watch/${encodeURIComponent(route.itemId)}`;
  return qs ? `${base}?${qs}` : base;
}

function formatTitleRoute(route: Extract<AppRoute, { kind: 'title' }>): string {
  const base = `/title/${encodeURIComponent(route.itemId)}`;
  return route.season === undefined ? base : `${base}?s=${route.season}`;
}

export function formatRoute(route: AppRoute): string {
  switch (route.kind) {
    case 'collection': {
      const qs = formatCollectionQuery(route.query);
      const path = SHORT_ADDRESSES.has(route.id) ? `/${route.id}` : `/collection/${route.id}`;
      return qs ? `${path}?${qs}` : path;
    }
    case 'discover': {
      const qs = formatDiscoverQuery(route.query);
      return qs ? `/discover?${qs}` : '/discover';
    }
    case 'schedule':
      return route.collection ? `/schedule/${encodeURIComponent(route.collection)}` : '/schedule';
    case 'downloads':
      return '/downloads';
    case 'system':
      return route.tab === 'storage' ? '/system/storage' : '/system';
    case 'settings':
      return `/settings/${route.section}`;
    case 'title':
      return formatTitleRoute(route);
    case 'watch':
      return formatWatchRoute(route);
  }
}

function parseTitleRoute(second: string, params: URLSearchParams): AppRoute | null {
  const itemId = safeDecode(second);
  if (!itemId) return null;
  const s = params.get('s');
  const season = s === 'all' ? s : parseNonNegativeInt(s);
  return { kind: 'title', itemId, ...(season === undefined ? {} : { season }) };
}

function parseWatchRoute(second: string, params: URLSearchParams): AppRoute | null {
  const itemId = safeDecode(second);
  if (!itemId) return null;
  const season = parseNonNegativeInt(params.get('s'));
  const episode = parseNonNegativeInt(params.get('e'));
  return { kind: 'watch', itemId, season, episode };
}

function parseSettingsRoute(second: string): AppRoute | null {
  const section = MOVED_SECTIONS[second] ?? (second as SettingsSectionId);
  return VALID_SETTINGS_SECTIONS.has(section) ? { kind: 'settings', section } : null;
}

function matchSingleRoute(first: string, params: URLSearchParams): AppRoute | null {
  if (SHORT_ADDRESSES.has(first)) {
    return { kind: 'collection', id: first, query: parseCollectionQuery(params) };
  }
  switch (first) {
    case 'discover':
      return { kind: 'discover', query: parseDiscoverQuery(params) };
    case 'schedule':
      return { kind: 'schedule' };
    case 'downloads':
      return { kind: 'downloads' };
    case 'system':
      return { kind: 'system' };
    case 'settings':
      return { kind: 'settings', section: 'profile' };
    default:
      return null;
  }
}

function matchPairRoute(first: string, second: string, params: URLSearchParams): AppRoute | null {
  switch (first) {
    case 'collection': {
      const id = safeDecode(second);
      return id ? { kind: 'collection', id, query: parseCollectionQuery(params) } : null;
    }
    case 'schedule': {
      const collection = safeDecode(second);
      return { kind: 'schedule', ...(collection ? { collection } : {}) };
    }
    case 'system':
      return second === 'storage' ? { kind: 'system', tab: 'storage' } : null;
    case 'settings':
      return parseSettingsRoute(second);
    case 'title':
      return parseTitleRoute(second, params);
    case 'watch':
      return parseWatchRoute(second, params);
    default:
      return null;
  }
}

export function parseRoute(pathname: string, search = ''): ParsedRoute {
  const cleanPath = pathname.replace(/\/+$/, '') || '/';
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  const segments = cleanPath === '/' ? [] : cleanPath.slice(1).split('/');
  const fullInput = `${pathname}${search}`;

  if (segments.length === 0) {
    return {
      route: { kind: 'collection', id: '', query: parseCollectionQuery(params) },
      canonical: false,
    };
  }

  const [first, second, ...rest] = segments;
  if (rest.length === 0) {
    const route = second
      ? matchPairRoute(first, second, params)
      : matchSingleRoute(first, params);
    if (route) {
      return { route, canonical: formatRoute(route) === fullInput };
    }
  }

  return { route: DEFAULT_ROUTE, canonical: false, isUnknown: true };
}
