import { useEffect, useMemo, useRef, useState } from 'react';
import type { MutableRefObject } from 'react';
import type { DiscoverSortMode, ListStatusFilter, SortDirection } from '../api/arrApi';
import type { Download, MediaItem } from '../types';
import { attachDownloads } from '../utils/downloads';
import {
  defaultDiscoverSortDir,
  extractTopGenres,
  filterDiscoverInLibrary,
  filterDiscoverItems,
  isInLibrary,
  NO_FILTERS,
  withLibraryTitles,
} from '../utils/mediaFilters';
import type { MediaFilters } from '../utils/mediaFilters';
import { getPageSlice } from '../utils/pagination';
import { DEFAULT_DISCOVER_QUERY } from '../utils/routes';
import type { DiscoverQuery, DiscoverTab } from '../utils/routes';
import { browseDiscover } from './useDiscoverSearch';

const DISCOVER_IN_LIBRARY_PAGE_SIZE = 60;

const DISCOVER_SORT_OPTIONS: { value: DiscoverSortMode; label: string; directions: [string, string] }[] = [
  { value: 'newest', label: 'Release Date', directions: ['Oldest First', 'Newest First'] },
  { value: 'popular', label: 'Popularity', directions: ['Least Popular', 'Most Popular'] },
  { value: 'rating', label: 'Rating', directions: ['Lowest First', 'Highest First'] },
];

export interface UseDiscoverStateParams {
  query: DiscoverQuery;
  onQueryChange: (next: DiscoverQuery) => void;
  items: MediaItem[];
  downloads: Download[];
  aniListConnected: boolean;
}

interface DiscoverFlags {
  sortMode: DiscoverSortMode;
  isSearching: boolean;
  hasFilters: boolean;
  isByMatch: boolean;
  hasListFilter: boolean;
  list: ListStatusFilter;
  isInLibraryMode: boolean;
  isFiltered: boolean;
  isSortChanged: boolean;
}

interface RemoteFetchSetters {
  setRemoteItems: (items: MediaItem[]) => void;
  setTotalPages: (pages: number) => void;
  setAvailableGenres: (genres: string[]) => void;
  setLoading: (loading: boolean) => void;
  setLoadFailed: (failed: boolean) => void;
}

function deriveDiscoverFlags(query: DiscoverQuery, aniListConnected: boolean): DiscoverFlags {
  const { tab, genre, season, release, sort, dir, q, library } = query;
  // Nobody knows how popular a title of the library is
  const sortMode = library === 'in-library' && sort === 'popular' ? 'newest' : sort;
  const isSearching = q.trim().length > 0;
  const hasFilters = tab !== 'all';
  // Results of a search come best match first
  const isByMatch = isSearching && library !== 'in-library';
  const hasListFilter = aniListConnected && tab === 'anime';
  const list = hasListFilter ? query.list : 'all';
  const isInLibraryMode = library === 'in-library';
  const isFiltered =
    library !== 'all' || genre !== 'All' || season !== 'all' || release !== 'all' || list !== 'all';
  const isSortChanged =
    !isByMatch && (sortMode !== 'newest' || dir !== defaultDiscoverSortDir(sortMode, release));
  return { sortMode, isSearching, hasFilters, isByMatch, hasListFilter, list, isInLibraryMode, isFiltered, isSortChanged };
}

function buildSortOptions(flags: DiscoverFlags) {
  if (flags.isByMatch) return [{ value: flags.sortMode, label: 'Best Match' }];
  if (flags.isInLibraryMode) return DISCOVER_SORT_OPTIONS.filter((o) => o.value !== 'popular');
  return DISCOVER_SORT_OPTIONS;
}

function buildBrowseParams(query: DiscoverQuery, flags: DiscoverFlags) {
  const { hasFilters, isByMatch, sortMode, list } = flags;
  return {
    tab: query.tab,
    query: query.q,
    genre: hasFilters ? query.genre : undefined,
    season: hasFilters ? query.season : undefined,
    sort: hasFilters && !isByMatch ? sortMode : undefined,
    dir: hasFilters && !isByMatch ? query.dir : undefined,
    status: hasFilters ? query.release : undefined,
    list: hasFilters ? list : undefined,
    library: query.library === 'not-in-library' ? ('not-in-library' as const) : undefined,
    page: query.page,
  };
}

function useSearchSync(
  searchQuery: string,
  inputValue: string,
  setInputValue: (value: string) => void,
  refs: {
    lastPushedQueryRef: MutableRefObject<string>;
    queryRef: MutableRefObject<DiscoverQuery>;
    onQueryChangeRef: MutableRefObject<(next: DiscoverQuery) => void>;
    searchDebounceRef: MutableRefObject<number | null>;
  }
) {
  const { lastPushedQueryRef, queryRef, onQueryChangeRef, searchDebounceRef } = refs;
  useEffect(() => {
    if (searchQuery === lastPushedQueryRef.current) return;
    if (searchDebounceRef.current !== null) window.clearTimeout(searchDebounceRef.current);
    searchDebounceRef.current = null;
    lastPushedQueryRef.current = searchQuery;
    setInputValue(searchQuery);
  }, [searchQuery, lastPushedQueryRef, searchDebounceRef, setInputValue]);

  useEffect(() => {
    if (inputValue === searchQuery) return;
    const timer = window.setTimeout(() => {
      searchDebounceRef.current = null;
      lastPushedQueryRef.current = inputValue;
      onQueryChangeRef.current({ ...queryRef.current, q: inputValue, page: 1 });
    }, 280);
    searchDebounceRef.current = timer;
    return () => {
      window.clearTimeout(timer);
      if (searchDebounceRef.current === timer) searchDebounceRef.current = null;
    };
  }, [inputValue, searchQuery, lastPushedQueryRef, queryRef, onQueryChangeRef, searchDebounceRef]);
}

function useRemoteDiscoverFetch(query: DiscoverQuery, flags: DiscoverFlags, retryNonce: number, setters: RemoteFetchSetters) {
  useEffect(() => {
    if (flags.isInLibraryMode) {
      setters.setLoading(false);
      setters.setLoadFailed(false);
      return;
    }
    let cancelled = false;
    setters.setLoading(true);
    setters.setLoadFailed(false);
    browseDiscover(buildBrowseParams(query, flags))
      .then((res) => {
        if (cancelled) return;
        setters.setRemoteItems(res.items);
        setters.setTotalPages(Math.max(1, res.totalPages));
        setters.setAvailableGenres(res.genres.length > 0 ? ['All', ...res.genres] : []);
      })
      .catch(() => {
        if (cancelled) return;
        setters.setRemoteItems([]);
        setters.setTotalPages(1);
        setters.setLoadFailed(true);
      })
      .finally(() => { if (!cancelled) setters.setLoading(false); });
    return () => { cancelled = true; };
  }, [
    query.tab, query.q, query.genre, query.season, query.release, query.library, query.dir, query.page,
    flags.list, flags.sortMode, flags.isInLibraryMode, flags.hasFilters, flags.isByMatch, retryNonce,
  ]);
}

function useInLibraryDiscoverData(items: MediaItem[], downloads: Download[], query: DiscoverQuery, flags: DiscoverFlags) {
  const { isInLibraryMode, list, sortMode } = flags;
  const { tab, genre, season, release, dir, q, page } = query;
  const matched = useMemo(() => {
    if (!isInLibraryMode) return [];
    const found = filterDiscoverInLibrary(items, { tab, genre, season, release, list, sort: sortMode, dir, query: q });
    return attachDownloads(found, downloads);
  }, [isInLibraryMode, items, downloads, tab, genre, season, release, list, sortMode, dir, q]);
  const genres = useMemo(() => {
    if (!isInLibraryMode || tab === 'all') return [];
    return extractTopGenres(items.filter((item) => isInLibrary(item) && item.category === tab));
  }, [isInLibraryMode, items, tab]);
  const paged = useMemo(() => getPageSlice(matched, page, DISCOVER_IN_LIBRARY_PAGE_SIZE), [matched, page]);
  return { genres, paged };
}

function createDiscoverHandlers(
  query: DiscoverQuery,
  onQueryChange: (next: DiscoverQuery) => void,
  flags: DiscoverFlags,
  clearLocalSearch: () => void,
  gridTopRef: MutableRefObject<HTMLDivElement | null>
) {
  const { sortMode } = flags;
  const { tab, dir, release, q, page } = query;
  return {
    onSelectTab: (nextTab: DiscoverTab) => {
      const nextSort = nextTab === 'all' ? 'newest' : sortMode;
      onQueryChange({ ...query, tab: nextTab, ...NO_FILTERS, sort: nextSort, dir: defaultDiscoverSortDir(nextSort, 'all'), page: 1 });
    },
    onSelectLibrary: (library: DiscoverQuery['library']) => onQueryChange({ ...query, library, page: 1 }),
    onChangeFilters: (patch: Partial<MediaFilters>) =>
      onQueryChange({ ...query, ...patch, dir: patch.release ? defaultDiscoverSortDir(sortMode, patch.release) : dir, page: 1 }),
    onSelectSort: (sort: DiscoverSortMode) =>
      onQueryChange({ ...query, sort, dir: defaultDiscoverSortDir(sort, release), page: 1 }),
    onSelectSortDir: (nextDir: SortDirection) => onQueryChange({ ...query, dir: nextDir, page: 1 }),
    onReset: () => onQueryChange({ ...DEFAULT_DISCOVER_QUERY, tab, q }),
    onResetEmptyFilters: () =>
      onQueryChange({ ...query, ...NO_FILTERS, library: 'all', dir: release === 'all' ? dir : defaultDiscoverSortDir(sortMode, 'all'), page: 1 }),
    onShowAll: () => onQueryChange({ ...query, library: 'all', page: 1 }),
    onClearSearch: () => {
      clearLocalSearch();
      if (q !== '') onQueryChange({ ...query, q: '', page: 1 });
    },
    onPageChange: (nextPage: number) => {
      if (nextPage === page) return;
      onQueryChange({ ...query, page: nextPage });
      const el = gridTopRef.current;
      window.scrollTo(0, el ? Math.max(0, el.getBoundingClientRect().top + window.scrollY - 80) : 0);
    },
  };
}

export function useDiscoverState({ query, onQueryChange, items, downloads, aniListConnected }: UseDiscoverStateParams) {
  // Preserve useState slot order 0..6 for direct hook-slot unit tests
  const [remoteItems, setRemoteItems] = useState<MediaItem[]>([]);
  const [availableGenres, setAvailableGenres] = useState<string[]>([]);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [retryNonce, setRetryNonce] = useState(0);
  const [inputValue, setInputValue] = useState(query.q);
  const gridTopRef = useRef<HTMLDivElement>(null);
  const lastPushedQueryRef = useRef(query.q);
  const queryRef = useRef(query);
  const onQueryChangeRef = useRef(onQueryChange);
  const searchDebounceRef = useRef<number | null>(null);
  queryRef.current = query;
  onQueryChangeRef.current = onQueryChange;

  const flags = deriveDiscoverFlags(query, aniListConnected);
  useSearchSync(query.q, inputValue, setInputValue, { lastPushedQueryRef, queryRef, onQueryChangeRef, searchDebounceRef });
  useRemoteDiscoverFetch(query, flags, retryNonce, { setRemoteItems, setTotalPages, setAvailableGenres, setLoading, setLoadFailed });

  // Overlay live library status (Installed / Not Installed / Downloading) onto Discover results
  const merged = useMemo(() => attachDownloads(withLibraryTitles(remoteItems, items), downloads), [remoteItems, items, downloads]);
  const inLibrary = useInLibraryDiscoverData(items, downloads, query, flags);

  useEffect(() => {
    if (flags.isInLibraryMode && items.length > 0 && query.page > inLibrary.paged.totalPages) {
      onQueryChange({ ...query, page: inLibrary.paged.totalPages });
    } else if (!flags.isInLibraryMode && !loading && !loadFailed && query.page > totalPages) {
      onQueryChange({ ...query, page: totalPages });
    }
  }, [flags.isInLibraryMode, items.length, loading, loadFailed, inLibrary.paged.totalPages, totalPages, query, onQueryChange]);

  const visible = useMemo(
    () => (flags.isInLibraryMode ? inLibrary.paged.items : filterDiscoverItems(merged, query.library)),
    [flags.isInLibraryMode, inLibrary.paged.items, merged, query.library]
  );

  const clearLocalSearch = () => {
    if (searchDebounceRef.current !== null) {
      window.clearTimeout(searchDebounceRef.current);
      searchDebounceRef.current = null;
    }
    setInputValue('');
    lastPushedQueryRef.current = '';
  };

  return {
    gridTopRef,
    flags,
    sortOptions: buildSortOptions(flags),
    loading,
    loadFailed,
    visible,
    allAlreadyInLibrary: query.library === 'not-in-library' && merged.length > 0,
    effectiveTotalPages: flags.isInLibraryMode ? inLibrary.paged.totalPages : totalPages,
    effectivePage: flags.isInLibraryMode ? inLibrary.paged.page : Math.min(Math.max(1, query.page), totalPages),
    effectiveGenres: flags.isInLibraryMode ? inLibrary.genres : availableGenres,
    inputValue,
    setInputValue,
    onRetry: () => setRetryNonce((n) => n + 1),
    handlers: createDiscoverHandlers(query, onQueryChange, flags, clearLocalSearch, gridTopRef),
  };
}
