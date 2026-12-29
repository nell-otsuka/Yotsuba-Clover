import type {
  DiscoverSortMode,
  DiscoverStatusFilter,
  ListStatusFilter,
  SortDirection,
} from '../api/arrApi';
import type { CategoryTab } from '../types';
import { LIST_STATUSES } from './anilist';
import {
  defaultCollectionSortDir,
  defaultDiscoverSortDir,
  NO_FILTERS,
} from './mediaFilters';
import type {
  DiscoverLibraryFilter,
  LibrarySortMode,
  LibraryStatusFilter,
  MediaFilters,
} from './mediaFilters';
import { parseSeasonFilter } from './releaseSeasons';

export interface CollectionQuery extends MediaFilters {
  status: LibraryStatusFilter;
  sort: LibrarySortMode;
  dir: SortDirection;
  page: number;
}

export interface DiscoverQuery extends MediaFilters {
  /** Missing in an address without one. Then the first one this server has is open. */
  tab?: CategoryTab;
  sort: DiscoverSortMode;
  dir: SortDirection;
  q: string;
  library: DiscoverLibraryFilter;
  page: number;
}

export const DEFAULT_COLLECTION_QUERY: CollectionQuery = {
  status: 'all',
  ...NO_FILTERS,
  sort: 'added',
  dir: 'desc',
  page: 1,
};

export const DEFAULT_DISCOVER_QUERY: DiscoverQuery = {
  ...NO_FILTERS,
  sort: 'popular',
  dir: 'desc',
  q: '',
  library: 'all',
  page: 1,
};

function parsePositiveInt(raw: string | null): number | undefined {
  if (!raw || !/^\d+$/.test(raw)) return undefined;
  const n = Number.parseInt(raw, 10);
  return Number.isSafeInteger(n) && n >= 1 ? n : undefined;
}

export function parseNonNegativeInt(raw: string | null): number | undefined {
  if (!raw || !/^\d+$/.test(raw)) return undefined;
  const n = Number.parseInt(raw, 10);
  return Number.isSafeInteger(n) && n >= 0 ? n : undefined;
}

function parseReleaseStatus(raw: string | null): DiscoverStatusFilter {
  return raw === 'upcoming' || raw === 'releasing' || raw === 'finished' ? raw : 'all';
}

/** Lowercase in the address, like the other filters. */
function parseListStatus(raw: string | null): ListStatusFilter {
  return LIST_STATUSES.find((status) => status.toLowerCase() === raw) ?? 'all';
}

function parseGenreParam(params: URLSearchParams): string {
  const genreRaw = params.get('genre')?.trim();
  return genreRaw && genreRaw.toLowerCase() !== 'all' ? genreRaw : 'All';
}

function parseSortDir(params: URLSearchParams, fallback: SortDirection): SortDirection {
  const dirRaw = params.get('dir');
  return dirRaw === 'asc' || dirRaw === 'desc' ? dirRaw : fallback;
}

function parseDiscoverTab(raw: string | null): CategoryTab | undefined {
  return raw === 'anime' || raw === 'movies' || raw === 'tv' ? raw : undefined;
}

function parseDiscoverLibrary(params: URLSearchParams): DiscoverLibraryFilter {
  const libraryRaw = params.get('library');
  if (libraryRaw === 'not-in-library' || libraryRaw === 'in-library') return libraryRaw;
  return params.get('hideInLibrary') === '1' ? 'not-in-library' : 'all';
}

function parseLibraryStatus(raw: string | null): LibraryStatusFilter {
  return raw === 'ready' || raw === 'saved' ? raw : 'all';
}

function parseLibrarySort(raw: string | null): LibrarySortMode {
  return raw === 'rating' || raw === 'year' || raw === 'title' || raw === 'size' ? raw : 'added';
}

function parseDiscoverSort(raw: string | null): DiscoverSortMode {
  return raw === 'newest' || raw === 'rating' ? raw : 'popular';
}

export function parseCollectionQuery(params: URLSearchParams): CollectionQuery {
  const status = parseLibraryStatus(params.get('status'));
  const genre = parseGenreParam(params);
  const sort = parseLibrarySort(params.get('sort'));
  const dir = parseSortDir(params, defaultCollectionSortDir(sort));
  const page = parsePositiveInt(params.get('page')) ?? 1;
  const season = parseSeasonFilter(params.get('season'));
  const release = parseReleaseStatus(params.get('release'));
  const list = parseListStatus(params.get('list'));

  return { status, genre, season, release, list, sort, dir, page };
}

export function parseDiscoverQuery(params: URLSearchParams): DiscoverQuery {
  const tab = parseDiscoverTab(params.get('tab'));
  const sort = parseDiscoverSort(params.get('sort'));
  const release = parseReleaseStatus(params.get('release') ?? params.get('status'));
  const season = parseSeasonFilter(params.get('season'));
  const list = parseListStatus(params.get('list'));
  const dir = parseSortDir(params, defaultDiscoverSortDir(sort, release));
  const q = params.get('q') || '';
  const library = parseDiscoverLibrary(params);
  const page = parsePositiveInt(params.get('page')) ?? 1;

  const { genre } = NO_FILTERS;
  return { ...(tab ? { tab } : {}), genre, season, release, list, sort, dir, q, library, page };
}

function appendSharedFilters(params: URLSearchParams, query: MediaFilters): void {
  if (query.genre && query.genre !== 'All') params.set('genre', query.genre);
  if (query.season !== 'all') params.set('season', query.season);
  if (query.release !== 'all') params.set('release', query.release);
  if (query.list !== 'all') params.set('list', query.list.toLowerCase());
}

export function formatCollectionQuery(query: CollectionQuery): string {
  const params = new URLSearchParams();
  if (query.status !== 'all') params.set('status', query.status);
  appendSharedFilters(params, query);
  if (query.sort !== 'added') params.set('sort', query.sort);
  if (query.dir !== defaultCollectionSortDir(query.sort)) params.set('dir', query.dir);
  if (query.page > 1) params.set('page', String(query.page));
  return params.toString();
}

export function formatDiscoverQuery(query: DiscoverQuery): string {
  const params = new URLSearchParams();
  if (query.tab) params.set('tab', query.tab);
  appendSharedFilters(params, query);
  if (query.sort !== 'popular') params.set('sort', query.sort);
  if (query.dir !== defaultDiscoverSortDir(query.sort, query.release)) {
    params.set('dir', query.dir);
  }
  if (query.q) params.set('q', query.q);
  if (query.library !== 'all') params.set('library', query.library);
  if (query.page > 1) params.set('page', String(query.page));
  return params.toString();
}
