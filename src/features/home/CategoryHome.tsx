import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { SortDirection } from '../../api/arrApi';
import { MediaFilterBar } from '../../components/ui/MediaFilterBar';
import { Pagination } from '../../components/ui/Pagination';
import { PosterCard } from '../../components/ui/PosterCard';
import { CategoryTab, MediaItem, ScheduleEvent } from '../../types';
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
import { COLLECTION_PAGE_SIZE, getPageSlice } from '../../utils/pagination';
import { CollectionQuery, DEFAULT_COLLECTION_QUERY } from '../../utils/routes';
import { ComingSoonCard } from './ComingSoonCard';
import { ContinueWatchingCard } from './ContinueWatchingCard';
import { HeroCarousel } from './HeroCarousel';

interface CategoryHomeProps {
  category: CategoryTab;
  query: CollectionQuery;
  onQueryChange: (next: CollectionQuery) => void;
  bannerRotationSec: number;
  isAdmin: boolean;
  canViewAdmin: boolean;
  items: MediaItem[];
  allItems: MediaItem[];
  schedule: ScheduleEvent[];
  loading?: boolean;
  onOpenItem: (item: MediaItem) => void;
  onWatchItem: (item: MediaItem, epNumber?: number, seasonNumber?: number) => void;
  onDownload: (item: MediaItem) => void;
  onOpenReleases: (item: MediaItem) => void;
  onGoToDiscover: () => void;
  onGoToSchedule: () => void;
}

export function CategoryHome({
  category,
  query,
  onQueryChange,
  bannerRotationSec,
  isAdmin,
  canViewAdmin,
  items,
  allItems,
  schedule,
  loading = false,
  onOpenItem,
  onWatchItem,
  onDownload,
  onOpenReleases,
  onGoToDiscover,
  onGoToSchedule,
}: CategoryHomeProps) {
  const [heroState, setHeroState] = useState<{ category: CategoryTab; index: number }>({
    category,
    index: 0,
  });
  const heroIndex = heroState.category === category ? heroState.index : 0;
  const gridTopRef = useRef<HTMLDivElement>(null);
  const { status: statusFilter, genre: selectedGenre, sort: sortMode, dir: sortDir } = query;

  const setStatusFilter = (status: LibraryStatusFilter) =>
    onQueryChange({ ...query, status, page: 1 });
  const setSelectedGenre = (genre: string) => onQueryChange({ ...query, genre, page: 1 });
  const setSortMode = (sort: LibrarySortMode) =>
    onQueryChange({ ...query, sort, dir: defaultCollectionSortDir(sort), page: 1 });
  const setSortDir = (dir: SortDirection) => onQueryChange({ ...query, dir, page: 1 });

  const libraryItems = useMemo(() => getLibraryItems(items), [items]);
  const heroSlides = useMemo(() => getHeroSlides(libraryItems, items), [libraryItems, items]);
  const genres = useMemo(() => extractTopGenres(libraryItems), [libraryItems]);
  const filteredItems = useMemo(
    () => filterAndSortLibrary(libraryItems, statusFilter, selectedGenre, sortMode, sortDir),
    [libraryItems, statusFilter, selectedGenre, sortMode, sortDir]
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
      saved: libraryItems.filter((i) => i.libraryStatus === 'saved').length,
    }),
    [libraryItems]
  );

  const continueWatching = useMemo(() => getContinueWatching(libraryItems), [libraryItems]);
  const upcomingSchedule = useMemo(
    () => getComingSoon(schedule, category),
    [schedule, category]
  );
  const hasSidebar = continueWatching.length > 0 || upcomingSchedule.length > 0;
  const isCollectionEmpty = libraryItems.length === 0;

  const handlePrevHero = useCallback(() => {
    setHeroState((prev) => {
      const current = prev.category === category ? prev.index : 0;
      return {
        category,
        index: (current - 1 + heroSlides.length) % Math.max(1, heroSlides.length),
      };
    });
  }, [category, heroSlides.length]);

  const handleNextHero = useCallback(() => {
    setHeroState((prev) => {
      const current = prev.category === category ? prev.index : 0;
      return {
        category,
        index: (current + 1) % Math.max(1, heroSlides.length),
      };
    });
  }, [category, heroSlides.length]);

  return (
    <div className="flex flex-col gap-6 pb-14">
      <HeroCarousel
        slides={heroSlides}
        activeIndex={heroIndex}
        bannerRotationSec={bannerRotationSec}
        isAdmin={isAdmin}
        onPrev={handlePrevHero}
        onNext={handleNextHero}
        onWatch={onWatchItem}
        onOpen={onOpenItem}
        onOpenReleases={onOpenReleases}
      />

      <div
        className={`grid grid-cols-1 gap-6 ${
          hasSidebar ? 'lg:grid-cols-[minmax(0,1fr)_260px] xl:grid-cols-[minmax(0,1fr)_300px]' : ''
        }`}
      >
        <div ref={gridTopRef} className="flex flex-col gap-4">
          {!isCollectionEmpty && (
            <MediaFilterBar<LibraryStatusFilter, LibrarySortMode>
              tabs={[
                { id: 'all', label: 'All', count: counts.all },
                { id: 'ready', label: 'Installed', count: counts.ready },
                { id: 'saved', label: 'Not Installed', count: counts.saved },
              ]}
              activeTab={statusFilter}
              onSelectTab={setStatusFilter}
              genres={genres}
              selectedGenre={selectedGenre}
              onSelectGenre={setSelectedGenre}
              sortOptions={[
                { value: 'added', label: 'Date Added' },
                { value: 'rating', label: 'Rating' },
                { value: 'year', label: 'Release Date' },
                { value: 'title', label: 'Title' },
                { value: 'size', label: 'File Size' },
              ]}
              sortValue={sortMode}
              onSelectSort={setSortMode}
              sortDir={sortDir}
              onSelectSortDir={setSortDir}
              sortAriaLabel="Sort library"
            />
          )}

          {isCollectionEmpty ? (
            loading ? (
              <div className="glass-panel flex items-center justify-center rounded-2xl px-6 py-20 text-zinc-400">
                <Loader2 className="h-6 w-6 animate-spin" />
              </div>
            ) : (
              <div className="glass-panel flex flex-col items-center justify-center rounded-2xl px-6 py-16 text-center">
                <p className="text-sm font-medium text-zinc-200">Nothing here yet</p>
                {canViewAdmin && (
                  <div className="mt-4">
                    <button
                      onClick={onGoToDiscover}
                      className="bg-accent text-accent-fg rounded-xl px-4 py-2 text-xs font-semibold transition-colors"
                    >
                      Open Discover
                    </button>
                  </div>
                )}
              </div>
            )
          ) : paged.items.length > 0 ? (
            <>
              <div
                className={`grid grid-cols-2 gap-3.5 sm:grid-cols-3 sm:gap-4 md:grid-cols-4 ${
                  hasSidebar ? '2xl:grid-cols-5' : 'lg:grid-cols-5 2xl:grid-cols-6'
                }`}
              >
                {paged.items.map((item) => (
                  <PosterCard
                    key={item.id}
                    item={item}
                    onOpen={onOpenItem}
                    onQuickPlay={(it) => onWatchItem(it, it.resumeEpisode, it.resumeSeason)}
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
                  className="glass-pill rounded-xl px-3.5 py-1.5 text-xs font-medium text-zinc-200 transition-colors"
                >
                  Reset Filters
                </button>
              </div>
            </div>
          )}
        </div>

        {hasSidebar && (
          <aside className="flex flex-col gap-5">
            {continueWatching.length > 0 && (
              <ContinueWatchingCard
                items={continueWatching}
                onOpen={onOpenItem}
                onResume={onWatchItem}
              />
            )}
            {upcomingSchedule.length > 0 && (
              <ComingSoonCard
                events={upcomingSchedule}
                allItems={allItems}
                onOpenItem={onOpenItem}
                onGoToSchedule={onGoToSchedule}
              />
            )}
          </aside>
        )}
      </div>
    </div>
  );
}
