import { useEffect, useMemo, useRef, useState } from 'react';
import { Search, X } from 'lucide-react';
import { SMALL_BUTTON_CLASS } from '../../components/ui/buttonClasses';
import { discoverApi, DiscoverSortMode } from '../../api/arrApi';
import { MediaFilterBar } from '../../components/ui/MediaFilterBar';
import { Pagination } from '../../components/ui/Pagination';
import { PosterCard } from '../../components/ui/PosterCard';
import { PosterGridSkeleton } from '../../components/ui/PosterGridSkeleton';
import { SelectMenu } from '../../components/ui/SelectMenu';
import { Download, MediaItem } from '../../types';
import { useFeatures } from '../../hooks/useFeatures';
import { CATEGORY_LABELS } from '../../utils/categories';
import { attachDownloads } from '../../utils/downloads';
import {
  defaultDiscoverSortDir,
  DiscoverLibraryFilter,
  extractTopGenres,
  filterDiscoverInLibrary,
  filterDiscoverItems,
  isInLibrary,
  NO_FILTERS,
  withLibraryTitles,
} from '../../utils/mediaFilters';
import { getPageSlice } from '../../utils/pagination';
import { DiscoverQuery, DiscoverTab } from '../../utils/routes';

const DISCOVER_IN_LIBRARY_PAGE_SIZE = 60;

interface DiscoverViewProps {
  query: DiscoverQuery;
  onQueryChange: (next: DiscoverQuery) => void;
  isAdmin: boolean;
  items: MediaItem[];
  downloads: Download[];
  aniListConnected: boolean;
  onOpenItem: (item: MediaItem) => void;
  onWatchItem: (item: MediaItem) => void;
  onDownload: (item: MediaItem) => void;
  onToggleInCatalog: (item: MediaItem) => void;
}

const DISCOVER_SORT_OPTIONS: { value: DiscoverSortMode; label: string }[] = [
  { value: 'newest', label: 'Release Date' },
  { value: 'popular', label: 'Popularity' },
  { value: 'rating', label: 'Rating' },
];

const DISCOVER_LIBRARY_OPTIONS: { value: DiscoverLibraryFilter; label: string }[] = [
  { value: 'all', label: 'All Titles' },
  { value: 'not-in-library', label: 'Not in Library' },
  { value: 'in-library', label: 'In Library' },
];

const GRID_COLUMNS =
  'grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 2xl:grid-cols-6';

export function DiscoverView({
  query,
  onQueryChange,
  isAdmin,
  items,
  downloads,
  aniListConnected,
  onOpenItem,
  onWatchItem,
  onDownload,
  onToggleInCatalog,
}: DiscoverViewProps) {
  const { categories } = useFeatures();
  const {
    tab: activeTab,
    genre,
    season,
    release,
    sort,
    dir: sortDir,
    q: searchQuery,
    library: libraryFilter,
    page,
  } = query;
  const [remoteItems, setRemoteItems] = useState<MediaItem[]>([]);
  const [availableGenres, setAvailableGenres] = useState<string[]>([]);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [retryNonce, setRetryNonce] = useState(0);
  const [inputValue, setInputValue] = useState(searchQuery);
  const gridTopRef = useRef<HTMLDivElement>(null);
  const lastPushedQueryRef = useRef(searchQuery);
  const queryRef = useRef(query);
  const onQueryChangeRef = useRef(onQueryChange);
  const searchDebounceRef = useRef<number | null>(null);
  queryRef.current = query;
  onQueryChangeRef.current = onQueryChange;

  // Nobody knows how popular a title of the library is
  const sortMode = query.library === 'in-library' && sort === 'popular' ? 'newest' : sort;
  const isSearching = searchQuery.trim().length > 0;
  const hasFilters = activeTab !== 'all';
  // Results of a search come best match first
  const isByMatch = isSearching && query.library !== 'in-library';
  const hasListFilter = aniListConnected && activeTab === 'anime';
  const list = hasListFilter ? query.list : 'all';
  const isInLibraryMode = libraryFilter === 'in-library';
  const isFiltered =
    libraryFilter !== 'all' ||
    genre !== 'All' ||
    season !== 'all' ||
    release !== 'all' ||
    list !== 'all';

  // Keep input synced with external route changes (e.g., Back/Forward, tab switch, Reset Filters)
  useEffect(() => {
    if (searchQuery !== lastPushedQueryRef.current) {
      if (searchDebounceRef.current !== null) {
        window.clearTimeout(searchDebounceRef.current);
        searchDebounceRef.current = null;
      }
      lastPushedQueryRef.current = searchQuery;
      setInputValue(searchQuery);
    }
  }, [searchQuery]);

  // Debounce pushing search query to the URL so rapid typing never hits Safari's replaceState limit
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
      if (searchDebounceRef.current === timer) {
        searchDebounceRef.current = null;
      }
    };
  }, [inputValue, searchQuery]);

  useEffect(() => {
    if (isInLibraryMode) {
      setLoading(false);
      setLoadFailed(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setLoadFailed(false);
    discoverApi
      .browse({
        tab: activeTab,
        query: searchQuery,
        genre: hasFilters ? genre : undefined,
        season: hasFilters ? season : undefined,
        sort: hasFilters && !isByMatch ? sortMode : undefined,
        dir: hasFilters && !isByMatch ? sortDir : undefined,
        status: hasFilters ? release : undefined,
        list: hasFilters ? list : undefined,
        library: libraryFilter === 'not-in-library' ? 'not-in-library' : undefined,
        page,
      })
      .then((res) => {
        if (cancelled) return;
        setRemoteItems(res.items);
        setTotalPages(Math.max(1, res.totalPages));
        setAvailableGenres(res.genres.length > 0 ? ['All', ...res.genres] : []);
      })
      .catch(() => {
        if (cancelled) return;
        setRemoteItems([]);
        setTotalPages(1);
        setLoadFailed(true);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [
    activeTab,
    searchQuery,
    genre,
    season,
    release,
    list,
    sortMode,
    sortDir,
    libraryFilter,
    isInLibraryMode,
    page,
    hasFilters,
    isByMatch,
    retryNonce,
  ]);

  // Overlay live library status (Installed / Not Installed / Downloading) onto Discover results
  const merged = useMemo(
    () => attachDownloads(withLibraryTitles(remoteItems, items), downloads),
    [remoteItems, items, downloads]
  );

  const inLibraryMatched = useMemo(() => {
    if (!isInLibraryMode) return [];
    const matched = filterDiscoverInLibrary(items, {
      tab: activeTab,
      genre,
      season,
      release,
      list,
      sort: sortMode,
      dir: sortDir,
      query: searchQuery,
    });
    return attachDownloads(matched, downloads);
  }, [
    isInLibraryMode,
    items,
    downloads,
    activeTab,
    genre,
    season,
    release,
    list,
    sortMode,
    sortDir,
    searchQuery,
  ]);

  const inLibraryGenres = useMemo(() => {
    if (!isInLibraryMode || activeTab === 'all') return [];
    const tabItems = items.filter((i) => isInLibrary(i) && i.category === activeTab);
    return extractTopGenres(tabItems);
  }, [isInLibraryMode, items, activeTab]);

  const inLibraryPaged = useMemo(
    () => getPageSlice(inLibraryMatched, page, DISCOVER_IN_LIBRARY_PAGE_SIZE),
    [inLibraryMatched, page]
  );

  useEffect(() => {
    if (isInLibraryMode && items.length > 0 && page > inLibraryPaged.totalPages) {
      onQueryChange({ ...query, page: inLibraryPaged.totalPages });
    } else if (!isInLibraryMode && !loading && !loadFailed && page > totalPages) {
      onQueryChange({ ...query, page: totalPages });
    }
  }, [
    isInLibraryMode,
    items.length,
    loading,
    loadFailed,
    page,
    inLibraryPaged.totalPages,
    totalPages,
    query,
    onQueryChange,
  ]);

  const visible = useMemo(
    () => (isInLibraryMode ? inLibraryPaged.items : filterDiscoverItems(merged, libraryFilter)),
    [isInLibraryMode, inLibraryPaged.items, merged, libraryFilter]
  );

  const effectiveTotalPages = isInLibraryMode ? inLibraryPaged.totalPages : totalPages;
  const effectivePage = isInLibraryMode
    ? inLibraryPaged.page
    : Math.min(Math.max(1, page), totalPages);
  const effectiveGenres = isInLibraryMode ? inLibraryGenres : availableGenres;

  const handlePageChange = (nextPage: number) => {
    if (nextPage === page) return;
    onQueryChange({ ...query, page: nextPage });
    const top = gridTopRef.current
      ? Math.max(0, gridTopRef.current.getBoundingClientRect().top + window.scrollY - 80)
      : 0;
    window.scrollTo(0, top);
  };

  const clearLocalSearch = () => {
    if (searchDebounceRef.current !== null) {
      window.clearTimeout(searchDebounceRef.current);
      searchDebounceRef.current = null;
    }
    setInputValue('');
    lastPushedQueryRef.current = '';
  };

  const trailingControls = (
    <>
      <div className="max-sm:-order-1">
        <SelectMenu<DiscoverLibraryFilter>
          ariaLabel="Filter by library status"
          fullWidth
          value={libraryFilter}
          options={DISCOVER_LIBRARY_OPTIONS}
          onChange={(library) => onQueryChange({ ...query, library, page: 1 })}
        />
      </div>
      <div
        className={`relative w-full xl:w-44 ${
          hasListFilter ? 'max-sm:-order-2 max-xl:col-span-full' : 'max-sm:-order-1'
        }`}
      >
        <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
        <input
          type="text"
          aria-label="Search discover"
          autoComplete="off"
          data-lpignore="true"
          data-1p-ignore="true"
          value={inputValue}
          onChange={(e) => setInputValue(e.target.value)}
          placeholder="Search..."
          className={`h-8 w-full rounded-xl border border-white/10 bg-[#0e0e13] pointer-coarse:h-10 pl-9 text-xs text-zinc-100 placeholder:text-zinc-500 outline-none focus:border-white/25 ${inputValue ? 'pr-7' : 'pr-2'}`}
        />
        {inputValue && (
          <button
            type="button"
            onClick={() => {
              clearLocalSearch();
              if (searchQuery !== '') {
                onQueryChange({ ...query, q: '', page: 1 });
              }
            }}
            aria-label="Clear search"
            className="absolute right-2 top-1/2 flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded-md text-zinc-400 transition-colors hover:text-white"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
    </>
  );

  return (
    <div ref={gridTopRef} className="flex flex-col gap-5 pb-14">
      <div className="flex flex-col gap-3">
        <MediaFilterBar<DiscoverTab, DiscoverSortMode>
          tabs={[
            { id: 'all', label: isInLibraryMode || isSearching ? 'All' : 'Trending' },
            ...categories.map((id) => ({ id, label: CATEGORY_LABELS[id] })),
          ]}
          activeTab={activeTab}
          onSelectTab={(nextTab) => {
            const nextSort = nextTab === 'all' ? 'newest' : sortMode;
            onQueryChange({
              ...query,
              tab: nextTab,
              ...NO_FILTERS,
              sort: nextSort,
              dir: defaultDiscoverSortDir(nextSort, 'all'),
              page: 1,
            });
          }}
          showFilters={hasFilters}
          showListFilter={hasListFilter}
          genres={effectiveGenres}
          filters={query}
          onChangeFilters={(patch) =>
            onQueryChange({
              ...query,
              ...patch,
              dir: patch.release ? defaultDiscoverSortDir(sortMode, patch.release) : sortDir,
              page: 1,
            })
          }
          sortOptions={
            isByMatch
              ? [{ value: sortMode, label: 'Best Match' }]
              : isInLibraryMode
                ? DISCOVER_SORT_OPTIONS.filter((option) => option.value !== 'popular')
                : DISCOVER_SORT_OPTIONS
          }
          sortValue={sortMode}
          onSelectSort={(sort) =>
            onQueryChange({ ...query, sort, dir: defaultDiscoverSortDir(sort, release), page: 1 })
          }
          sortDir={isByMatch ? undefined : sortDir}
          onSelectSortDir={(dir) => onQueryChange({ ...query, dir, page: 1 })}
          sortAriaLabel="Sort discover results"
          trailing={trailingControls}
        />
      </div>

      {loading ? (
        <PosterGridSkeleton className={GRID_COLUMNS} />
      ) : loadFailed ? (
        <div className="glass-panel flex flex-col items-center justify-center rounded-2xl px-6 py-16 text-center">
          <p className="text-sm font-medium text-zinc-200">Could not load titles right now</p>
          <div className="mt-4">
            <button
              type="button"
              onClick={() => setRetryNonce((n) => n + 1)}
              className={SMALL_BUTTON_CLASS}
            >
              Try Again
            </button>
          </div>
        </div>
      ) : visible.length > 0 ? (
        <>
          <div className={`grid ${GRID_COLUMNS}`}>
            {visible.map((item) => (
              <PosterCard
                key={item.id}
                item={item}
                marksInstalled={!isInLibraryMode}
                onOpen={onOpenItem}
                onWatch={onWatchItem}
                onDownload={isAdmin ? onDownload : undefined}
                onToggleInCatalog={isAdmin ? onToggleInCatalog : undefined}
              />
            ))}
          </div>
          <Pagination
            page={effectivePage}
            totalPages={effectiveTotalPages}
            onPageChange={handlePageChange}
          />
        </>
      ) : libraryFilter === 'not-in-library' && merged.length > 0 ? (
        <>
          <div className="glass-panel flex flex-col items-center justify-center rounded-2xl px-6 py-16 text-center">
            <p className="text-sm font-medium text-zinc-200">
              Everything on this page is already in your library
            </p>
            <div className="mt-4">
              <button
                type="button"
                onClick={() => onQueryChange({ ...query, library: 'all', page: 1 })}
                className={SMALL_BUTTON_CLASS}
              >
                Show All
              </button>
            </div>
          </div>
          <Pagination
            page={effectivePage}
            totalPages={effectiveTotalPages}
            onPageChange={handlePageChange}
          />
        </>
      ) : (
        <div className="glass-panel flex flex-col items-center justify-center rounded-2xl px-6 py-16 text-center">
          <p className="text-sm font-medium text-zinc-200">
            {!isSearching
              ? 'No titles match these filters'
              : isFiltered
                ? 'No titles match your search and filters'
                : 'No titles match your search'}
          </p>
          <div className="mt-4 flex gap-2 empty:hidden">
            {isSearching && (
              <button
                type="button"
                onClick={() => {
                  clearLocalSearch();
                  onQueryChange({ ...query, q: '', page: 1 });
                }}
                className={SMALL_BUTTON_CLASS}
              >
                Clear Search
              </button>
            )}
            {isFiltered && (
              <button
                type="button"
                onClick={() =>
                  onQueryChange({ ...query, ...NO_FILTERS, library: 'all', page: 1 })
                }
                className={SMALL_BUTTON_CLASS}
              >
                Reset Filters
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
