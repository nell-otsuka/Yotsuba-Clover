import { useEffect, useMemo, useRef, useState } from 'react';
import { Compass } from 'lucide-react';
import type { SortDirection } from '../../api/arrApi';
import type { MarkChoice } from '../../api/libraryApi';
import { SMALL_BUTTON_CLASS } from '../../components/ui/buttonClasses';
import { MediaFilterBar } from '../../components/ui/MediaFilterBar';
import { CardRowSkeleton } from '../../components/ui/CardRowSkeleton';
import { Pagination } from '../../components/ui/Pagination';
import { PosterCard } from '../../components/ui/PosterCard';
import { PosterGridSkeleton } from '../../components/ui/PosterGridSkeleton';
import { useFeatures } from '../../hooks/useFeatures';
import type { MediaItem, ScheduleEvent } from '../../types';
import { Collection, isEventInCollection } from '../../utils/collections';
import {
  defaultCollectionSortDir,
  extractTopGenres,
  filterAndSortLibrary,
  getComingSoon,
  getContinueWatching,
  getHeroSlides,
  getLibraryItems,
  LibrarySortMode,
  LibraryStatusFilter,
} from '../../utils/mediaFilters';
import { hasAired, isMovieFormat } from '../../utils/format';
import { recallHomeRows, rememberHomeRows } from '../../utils/homeRows';
import { findScheduleMediaItem } from '../../utils/schedule';
import { COLLECTION_PAGE_SIZE, getPageSlice } from '../../utils/pagination';
import { CollectionQuery, DEFAULT_COLLECTION_QUERY } from '../../utils/routes';
import { ComingSoonCard } from './ComingSoonCard';
import { ContinueWatchingCard } from './ContinueWatchingCard';
import { HeroCarousel } from './HeroCarousel';

const COMING_SOON_SIZE = 12;
const GRID_COLUMNS =
  'grid-cols-2 gap-3.5 sm:grid-cols-3 sm:gap-4 md:grid-cols-4 lg:grid-cols-5 2xl:grid-cols-6';

interface CategoryHomeProps {
  collection: Collection;
  query: CollectionQuery;
  onQueryChange: (next: CollectionQuery) => void;
  bannerRotationSec: number;
  isAdmin: boolean;
  canViewAdmin: boolean;
  items: MediaItem[];
  allItems: MediaItem[];
  aniListConnected: boolean;
  schedule: ScheduleEvent[];
  isScheduleLoading: boolean;
  loading?: boolean;
  onOpenItem: (item: MediaItem) => void;
  onOpenUnknown?: (mediaId: string) => void;
  onWatchItem: (item: MediaItem) => void;
  onMark: (item: MediaItem, choice: MarkChoice) => void;
  onLeaveContinueWatching: (item: MediaItem) => void;
  onDownload: (item: MediaItem) => void;
  onGoToDiscover: () => void;
  onGoToSchedule: () => void;
}

export function CategoryHome({
  collection,
  query,
  onQueryChange,
  bannerRotationSec,
  isAdmin,
  canViewAdmin,
  items,
  allItems,
  aniListConnected,
  schedule,
  isScheduleLoading,
  loading = false,
  onOpenItem,
  onOpenUnknown,
  onWatchItem,
  onMark,
  onLeaveContinueWatching,
  onDownload,
  onGoToDiscover,
  onGoToSchedule,
}: CategoryHomeProps) {
  const { discover } = useFeatures();
  const [heroIndex, setHeroIndex] = useState(0);
  const gridTopRef = useRef<HTMLDivElement>(null);
  const { status: statusFilter, genre, season, release, sort: sortMode, dir: sortDir } = query;

  const setStatusFilter = (status: LibraryStatusFilter) =>
    onQueryChange({ ...query, status, page: 1 });
  const setSortMode = (sort: LibrarySortMode) =>
    onQueryChange({ ...query, sort, dir: defaultCollectionSortDir(sort), page: 1 });
  const setSortDir = (dir: SortDirection) => onQueryChange({ ...query, dir, page: 1 });

  const libraryItems = useMemo(() => getLibraryItems(items), [items]);
  const heroSlides = useMemo(() => getHeroSlides(items), [items]);
  const hasListFilter = aniListConnected && libraryItems.some((i) => i.category === 'anime');
  const list = hasListFilter ? query.list : 'all';
  const genres = useMemo(() => extractTopGenres(libraryItems), [libraryItems]);
  const firstYear = useMemo(
    () =>
      libraryItems.reduce(
        (first, item) => Math.min(first, Number(item.year) || first),
        new Date().getFullYear()
      ),
    [libraryItems]
  );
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

  const handlePageChange = (nextPage: number) => {
    if (nextPage === paged.page) return;
    onQueryChange({ ...query, page: nextPage });
    const top = gridTopRef.current
      ? Math.max(0, gridTopRef.current.getBoundingClientRect().top + window.scrollY - 80)
      : 0;
    window.scrollTo(0, top);
  };

  const counts = useMemo(
    () => ({
      all: libraryItems.length,
      ready: libraryItems.filter((i) => i.libraryStatus === 'ready').length,
      saved: libraryItems.filter((i) => i.libraryStatus !== 'ready').length,
    }),
    [libraryItems]
  );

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
  const isCollectionEmpty = libraryItems.length === 0;
  const isFirstLoad = isCollectionEmpty && loading;

  // Rows that come later keep their place when they were there last time
  const [lastRows] = useState(() => recallHomeRows(collection.id));
  const hasWatching = continueWatching.length > 0;
  const hasSoon = upcomingSchedule.length > 0;
  /** On the first visit the list waits for the rows above it. */
  const isListWaiting = isFirstLoad || (!lastRows && isScheduleLoading && !hasSoon);
  useEffect(() => {
    if (loading || isScheduleLoading) return;
    rememberHomeRows(collection.id, { watching: hasWatching, soon: hasSoon });
  }, [loading, isScheduleLoading, collection.id, hasWatching, hasSoon]);

  return (
    <div className="flex flex-col gap-7 pb-14 sm:gap-9">
      {isFirstLoad && (
        <div className="-mx-3.5 -mt-[72px] h-[508px] animate-pulse bg-white/[0.03] sm:-mx-7 sm:-mt-[88px] sm:h-[520px] lg:h-[clamp(504px,68vh,720px)]" />
      )}
      <HeroCarousel
        slides={heroSlides}
        activeIndex={heroIndex}
        bannerRotationSec={bannerRotationSec}
        onSelect={setHeroIndex}
        onWatch={onWatchItem}
        onOpen={onOpenItem}
      />

      <ContinueWatchingCard
        items={continueWatching}
        onOpen={onOpenItem}
        onWatch={onWatchItem}
        onMark={onMark}
        onLeave={onLeaveContinueWatching}
      />
      {isFirstLoad && lastRows?.watching && (
        <CardRowSkeleton title="Continue Watching" kind="video" />
      )}
      {isScheduleLoading && !hasSoon && lastRows?.soon && (
        <CardRowSkeleton title="Coming Soon" kind="event" />
      )}
      <ComingSoonCard
        events={upcomingSchedule}
        allItems={allItems}
        onOpenItem={onOpenItem}
        onOpenUnknown={onOpenUnknown}
        onGoToSchedule={onGoToSchedule}
      />

      {/* At least one screen high, so a filter that leaves few titles does not move the page */}
      <div
        ref={gridTopRef}
        className={`flex flex-col gap-4 ${isCollectionEmpty ? '' : 'min-h-dvh'}`}
      >
        {isListWaiting && <div className="h-9.5 animate-pulse rounded-xl bg-white/[0.03] pointer-coarse:h-10" />}
        {!isCollectionEmpty && !isListWaiting && (
          <MediaFilterBar<LibraryStatusFilter, LibrarySortMode>
            tabs={[
              { id: 'all', label: 'All', count: counts.all },
              { id: 'ready', label: 'Installed', count: counts.ready },
              { id: 'saved', label: 'Not Installed', count: counts.saved },
            ]}
            activeTab={statusFilter}
            onSelectTab={setStatusFilter}
            showListFilter={hasListFilter}
            isMoviesOnly={libraryItems.every((i) => isMovieFormat(i.format))}
            genres={genres}
            filters={query}
            onChangeFilters={(patch) => onQueryChange({ ...query, ...patch, page: 1 })}
            firstYear={firstYear}
            sortOptions={[
              { value: 'added', label: 'Date Added', directions: ['Oldest First', 'Newest First'] },
              { value: 'year', label: 'Release Date', directions: ['Oldest First', 'Newest First'] },
              { value: 'rating', label: 'Rating', directions: ['Lowest First', 'Highest First'] },
              { value: 'size', label: 'File Size', directions: ['Smallest First', 'Largest First'] },
              { value: 'title', label: 'Title', directions: ['A to Z', 'Z to A'] },
            ]}
            sortValue={sortMode}
            onSelectSort={setSortMode}
            sortDir={sortDir}
            onSelectSortDir={setSortDir}
            isSortChanged={sortMode !== 'added' || sortDir !== 'desc'}
            onReset={() => onQueryChange({ ...DEFAULT_COLLECTION_QUERY, status: statusFilter })}
          />
        )}

        {isListWaiting ? (
          <PosterGridSkeleton className={GRID_COLUMNS} />
        ) : isCollectionEmpty ? (
            <div className="glass-panel flex flex-col items-center justify-center rounded-2xl px-6 py-16 text-center">
              <p className="text-sm font-medium text-zinc-200">Nothing Here Yet</p>
              {canViewAdmin && discover && (
                <div className="mt-4">
                  <button onClick={onGoToDiscover} className={SMALL_BUTTON_CLASS}>
                    <Compass className="h-3.5 w-3.5 text-zinc-400" />
                    Open Discover
                  </button>
                </div>
              )}
            </div>
        ) : paged.items.length > 0 ? (
          <>
            <div className={`grid ${GRID_COLUMNS}`}>
              {paged.items.map((item) => (
                <PosterCard
                  key={item.id}
                  item={item}
                  onOpen={onOpenItem}
                  onWatch={onWatchItem}
                  onDownload={isAdmin ? onDownload : undefined}
                />
              ))}
            </div>
            <Pagination
              page={paged.page}
              totalPages={paged.totalPages}
              onPageChange={handlePageChange}
            />
          </>
        ) : (
          <div className="glass-panel flex flex-col items-center justify-center rounded-2xl px-6 py-16 text-center">
            <p className="text-sm font-medium text-zinc-200">No titles match these filters</p>
            <div className="mt-4">
              <button
                onClick={() =>
                  onQueryChange({ ...DEFAULT_COLLECTION_QUERY, sort: sortMode, dir: sortDir })
                }
                className={SMALL_BUTTON_CLASS}
              >
                Reset Filters
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
