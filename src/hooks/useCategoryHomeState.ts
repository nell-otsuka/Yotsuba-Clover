import { useEffect, useMemo, useRef, useState } from 'react';
import type { SortDirection } from '../api/arrApi';
import type { MediaItem, ScheduleEvent } from '../types';
import { isEventInCollection } from '../utils/collections';
import type { Collection } from '../utils/collections';
import { hasAired, isMovieFormat } from '../utils/format';
import { recallHomeRows, rememberHomeRows } from '../utils/homeRows';
import {
  defaultCollectionSortDir,
  extractTopGenres,
  filterAndSortLibrary,
  getComingSoon,
  getContinueWatching,
  getHeroSlides,
  getLibraryItems,
} from '../utils/mediaFilters';
import type { LibrarySortMode, LibraryStatusFilter, MediaFilters } from '../utils/mediaFilters';
import { COLLECTION_PAGE_SIZE, getPageSlice } from '../utils/pagination';
import { DEFAULT_COLLECTION_QUERY } from '../utils/routes';
import type { CollectionQuery } from '../utils/routes';
import { findScheduleMediaItem } from '../utils/schedule';
import { useFeatures } from './useFeatures';

const COMING_SOON_SIZE = 12;

export interface UseCategoryHomeStateParams {
  collection: Collection;
  query: CollectionQuery;
  onQueryChange: (next: CollectionQuery) => void;
  items: MediaItem[];
  allItems: MediaItem[];
  aniListConnected: boolean;
  schedule: ScheduleEvent[];
  isScheduleLoading: boolean;
  loading: boolean;
}

function computeFirstYear(libraryItems: MediaItem[]): number {
  return libraryItems.reduce(
    (first, item) => Math.min(first, Number(item.year) || first),
    new Date().getFullYear()
  );
}

function computeCounts(libraryItems: MediaItem[]) {
  return {
    all: libraryItems.length,
    ready: libraryItems.filter((item) => item.libraryStatus === 'ready').length,
    saved: libraryItems.filter((item) => item.libraryStatus !== 'ready').length,
  };
}

function useLibraryListing(
  items: MediaItem[],
  query: CollectionQuery,
  onQueryChange: (next: CollectionQuery) => void,
  aniListConnected: boolean
) {
  const { status: statusFilter, genre, season, release, sort: sortMode, dir: sortDir } = query;
  const libraryItems = useMemo(() => getLibraryItems(items), [items]);
  const heroSlides = useMemo(() => getHeroSlides(items), [items]);
  const hasListFilter = aniListConnected && libraryItems.some((item) => item.category === 'anime');
  const list = hasListFilter ? query.list : 'all';
  const genres = useMemo(() => extractTopGenres(libraryItems), [libraryItems]);
  const firstYear = useMemo(() => computeFirstYear(libraryItems), [libraryItems]);
  const isMoviesOnly = useMemo(
    () => libraryItems.every((item) => isMovieFormat(item.format)),
    [libraryItems]
  );
  const counts = useMemo(() => computeCounts(libraryItems), [libraryItems]);

  const filteredItems = useMemo(
    () =>
      filterAndSortLibrary(
        libraryItems,
        statusFilter,
        { genre, season, release, list },
        sortMode,
        sortDir
      ),
    [libraryItems, statusFilter, genre, season, release, list, sortMode, sortDir]
  );
  const paged = useMemo(
    () => getPageSlice(filteredItems, query.page, COLLECTION_PAGE_SIZE),
    [filteredItems, query.page]
  );

  useEffect(() => {
    if (libraryItems.length > 0 && query.page > paged.totalPages) {
      onQueryChange({ ...query, page: paged.totalPages });
    }
  }, [libraryItems.length, query, paged.totalPages, onQueryChange]);

  return { libraryItems, heroSlides, hasListFilter, genres, firstYear, isMoviesOnly, counts, paged };
}

function useCategoryHomeRows(params: {
  collection: Collection;
  allItems: MediaItem[];
  libraryItems: MediaItem[];
  schedule: ScheduleEvent[];
  loading: boolean;
  isScheduleLoading: boolean;
}) {
  const { collection, allItems, libraryItems, schedule, loading, isScheduleLoading } = params;
  const continueWatching = useMemo(
    () => getContinueWatching(libraryItems, Infinity),
    [libraryItems]
  );
  const upcomingSchedule = useMemo(
    () =>
      getComingSoon(
        schedule.filter(
          (event) =>
            !hasAired(event) &&
            isEventInCollection(event, findScheduleMediaItem(allItems, event.mediaId), collection)
        ),
        COMING_SOON_SIZE
      ),
    [schedule, allItems, collection]
  );

  // Rows that come later keep their place when they were there last time
  const [lastRows] = useState(() => recallHomeRows(collection.id));
  const hasWatching = continueWatching.length > 0;
  const hasSoon = upcomingSchedule.length > 0;
  const isCollectionEmpty = libraryItems.length === 0;
  const isFirstLoad = isCollectionEmpty && loading;
  /** On the first visit the list waits for the rows above it. */
  const isListWaiting = isFirstLoad || (!lastRows && isScheduleLoading && !hasSoon);

  useEffect(() => {
    if (loading || isScheduleLoading) return;
    rememberHomeRows(collection.id, { watching: hasWatching, soon: hasSoon });
  }, [loading, isScheduleLoading, collection.id, hasWatching, hasSoon]);

  return {
    continueWatching,
    upcomingSchedule,
    lastRows,
    hasSoon,
    isCollectionEmpty,
    isFirstLoad,
    isListWaiting,
  };
}

export function useCategoryHomeState(params: UseCategoryHomeStateParams) {
  const {
    collection,
    query,
    onQueryChange,
    items,
    allItems,
    aniListConnected,
    schedule,
    isScheduleLoading,
    loading,
  } = params;
  const { discover } = useFeatures();
  const [heroIndex, setHeroIndex] = useState(0);
  const gridTopRef = useRef<HTMLDivElement>(null);

  const listing = useLibraryListing(items, query, onQueryChange, aniListConnected);
  const rows = useCategoryHomeRows({
    collection,
    allItems,
    libraryItems: listing.libraryItems,
    schedule,
    loading,
    isScheduleLoading,
  });

  const handlePageChange = (nextPage: number) => {
    if (nextPage === listing.paged.page) return;
    onQueryChange({ ...query, page: nextPage });
    const el = gridTopRef.current;
    window.scrollTo(0, el ? Math.max(0, el.getBoundingClientRect().top + window.scrollY - 80) : 0);
  };

  const handlers = {
    onSelectTab: (status: LibraryStatusFilter) => onQueryChange({ ...query, status, page: 1 }),
    onSelectSort: (sort: LibrarySortMode) =>
      onQueryChange({ ...query, sort, dir: defaultCollectionSortDir(sort), page: 1 }),
    onSelectSortDir: (dir: SortDirection) => onQueryChange({ ...query, dir, page: 1 }),
    onChangeFilters: (patch: Partial<MediaFilters>) =>
      onQueryChange({ ...query, ...patch, page: 1 }),
    onReset: () => onQueryChange({ ...DEFAULT_COLLECTION_QUERY, status: query.status }),
    onResetEmptyFilters: () =>
      onQueryChange({ ...DEFAULT_COLLECTION_QUERY, sort: query.sort, dir: query.dir }),
    onPageChange: handlePageChange,
  };

  return {
    discover,
    heroIndex,
    setHeroIndex,
    gridTopRef,
    listing,
    rows,
    handlers,
  };
}
