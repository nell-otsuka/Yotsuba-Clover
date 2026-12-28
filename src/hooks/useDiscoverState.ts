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

/** An answer together with what was asked, so nothing is decided from the answer to something else. */
interface RemoteResult {
  queryKey: string;
  items: MediaItem[];
  totalPages: number;
  genres: string[];
  failed: boolean;
}

const NO_RESULT: RemoteResult = { queryKey: '', items: [], totalPages: 1, genres: [], failed: false };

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

function useRemoteDiscover(query: DiscoverQuery, flags: DiscoverFlags) {
  const [result, setResult] = useState(NO_RESULT);
  const [retryNonce, setRetryNonce] = useState(0);
  const params = buildBrowseParams(query, flags);
  const paramsRef = useRef(params);
  paramsRef.current = params;
  const queryKey = JSON.stringify([retryNonce, params]);
  const { isInLibraryMode } = flags;
  useEffect(() => {
    if (isInLibraryMode) {
      // An error is not shown again while the same question is asked once more
      setResult((prev) => (prev.failed ? { ...prev, queryKey: '' } : prev));
      return;
    }
    let cancelled = false;
    browseDiscover(paramsRef.current)
      .then((res) => {
        if (cancelled) return;
        const genres = res.genres.length > 0 ? ['All', ...res.genres] : [];
        setResult({ queryKey, items: res.items, totalPages: Math.max(1, res.totalPages), genres, failed: false });
      })
      .catch(() => {
        if (cancelled) return;
        setResult(({ genres }) => ({ ...NO_RESULT, queryKey, genres, failed: true }));
      });
    return () => { cancelled = true; };
  }, [queryKey, isInLibraryMode]);

  const isAnswered = result.queryKey === queryKey;
  return {
    items: result.items,
    genres: result.genres,
    // Until the answer is there, the page of the address counts
    totalPages: isAnswered ? result.totalPages : Math.max(result.totalPages, query.page),
    loading: !isInLibraryMode && !isAnswered,
    loadFailed: !isInLibraryMode && isAnswered && result.failed,
    onRetry: () => setRetryNonce((n) => n + 1),
  };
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
  const { items: remoteItems, genres: remoteGenres, totalPages, loading, loadFailed, onRetry } = useRemoteDiscover(query, flags);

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
    effectiveGenres: flags.isInLibraryMode ? inLibrary.genres : remoteGenres,
    inputValue,
    setInputValue,
    onRetry,
    handlers: createDiscoverHandlers(query, onQueryChange, flags, clearLocalSearch, gridTopRef),
  };
}
