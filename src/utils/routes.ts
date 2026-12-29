import type { NavTab } from '../types';
import type { Features } from './features';
import type { AppRoute } from './routeParser';
import { DEFAULT_COLLECTION_QUERY, DEFAULT_DISCOVER_QUERY } from './routeQuery';

export { parseCardId, parseTmdbItemId } from './cards';
export { canAccessRoute, resolveRouteItem } from './routeAccess';
export { DEFAULT_ROUTE, formatRoute, parseRoute } from './routeParser';
export type { AppRoute, ParsedRoute, SettingsSectionId } from './routeParser';
export { DEFAULT_COLLECTION_QUERY, DEFAULT_DISCOVER_QUERY } from './routeQuery';
export type { CollectionQuery, DiscoverQuery } from './routeQuery';

/** The start page: the first collection. */
export function homeRoute({ collections }: Features): AppRoute {
  return routeForTab(collections[0]?.id ?? '');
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

export function isEditableElement(el: Element | null): boolean {
  if (!el) return false;
  const tag = el.tagName?.toUpperCase();
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  const htmlEl = el as Partial<HTMLElement>;
  if (htmlEl.isContentEditable) return true;
  const attr = typeof el.getAttribute === 'function' ? el.getAttribute('contenteditable') : null;
  return attr === '' || attr === 'true' || attr === 'plaintext-only';
}
