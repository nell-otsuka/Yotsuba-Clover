import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pagination } from '../../components/ui/Pagination';
import { PosterCard } from '../../components/ui/PosterCard';
import { SelectMenu } from '../../components/ui/SelectMenu';
import { CategoryTab, MediaItem, ScheduleEvent } from '../../types';
import {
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
  onOpenItem: (item: MediaItem) => void;
  onWatchItem: (item: MediaItem, epNumber?: number, seasonNumber?: number) => void;
  onQuickDownload: (item: MediaItem) => void;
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
  onOpenItem,
  onWatchItem,
  onQuickDownload,
  onOpenReleases,
  onGoToDiscover,
  onGoToSchedule,
}: CategoryHomeProps) {
  const [heroIndex, setHeroIndex] = useState(0);
  const gridTopRef = useRef<HTMLDivElement>(null);
  const { status: statusFilter, genre: selectedGenre, sort: sortMode } = query;

  useEffect(() => {
    setHeroIndex(0);
  }, [category]);

  const setStatusFilter = (status: LibraryStatusFilter) =>
    onQueryChange({ ...query, status, page: 1 });
  const setSelectedGenre = (genre: string) => onQueryChange({ ...query, genre, page: 1 });
  const setSortMode = (sort: LibrarySortMode) => onQueryChange({ ...query, sort, page: 1 });

  const libraryItems = useMemo(() => getLibraryItems(items), [items]);
  const heroSlides = useMemo(() => getHeroSlides(libraryItems, items), [libraryItems, items]);
  const genres = useMemo(() => extractTopGenres(libraryItems), [libraryItems]);
  const filteredItems = useMemo(
    () => filterAndSortLibrary(libraryItems, statusFilter, selectedGenre, sortMode),
    [libraryItems, statusFilter, selectedGenre, sortMode]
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
    setHeroIndex((idx) => (idx - 1 + heroSlides.length) % Math.max(1, heroSlides.length));
  }, [heroSlides.length]);

  const handleNextHero = useCallback(() => {
    setHeroIndex((idx) => (idx + 1) % Math.max(1, heroSlides.length));
  }, [heroSlides.length]);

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
        onQuickDownload={onQuickDownload}
        onOpenReleases={onOpenReleases}
      />

      <div
        className={`grid grid-cols-1 gap-6 ${hasSidebar ? 'xl:grid-cols-[1fr_300px]' : ''}`}
      >
        <div ref={gridTopRef} className="flex flex-col gap-4">
          {!isCollectionEmpty && (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center rounded-xl border border-white/[0.08] bg-white/[0.025] p-1">
                {(
                  [
                    { id: 'all', label: 'All', count: counts.all },
                    { id: 'ready', label: 'Installed', count: counts.ready },
                    { id: 'saved', label: 'Not Installed', count: counts.saved },
                  ] as { id: LibraryStatusFilter; label: string; count: number }[]
                ).map((pill) => (
                  <button
                    key={pill.id}
                    onClick={() => setStatusFilter(pill.id)}
                    className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                      statusFilter === pill.id
                        ? 'bg-accent text-accent-fg'
                        : 'text-zinc-400 hover:text-zinc-100'
                    }`}
                  >
                    <span>{pill.label}</span>
                    <span
                      className={`text-[10px] tabular-nums ${
                        statusFilter === pill.id ? 'text-black/60' : 'text-zinc-600'
                      }`}
                    >
                      {pill.count}
                    </span>
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-3 text-xs">
                {genres.length > 1 && (
                  <div className="flex items-center gap-2">
                    <span className="text-zinc-500">Genre</span>
                    <SelectMenu
                      ariaLabel="Filter by genre"
                      value={selectedGenre}
                      options={genres.map((g) => ({ value: g, label: g }))}
                      onChange={setSelectedGenre}
                    />
                  </div>
                )}

                <div className="flex items-center gap-2">
                  <span className="text-zinc-500">Sort</span>
                  <SelectMenu<LibrarySortMode>
                    ariaLabel="Sort library"
                    value={sortMode}
                    options={[
                      { value: 'recent', label: 'Library Priority' },
                      { value: 'rating', label: 'Top Rated' },
                      { value: 'year', label: 'Newest Year' },
                      { value: 'title', label: 'A - Z' },
                    ]}
                    onChange={setSortMode}
                  />
                </div>
              </div>
            </div>
          )}

          {isCollectionEmpty ? (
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
          ) : paged.items.length > 0 ? (
            <>
              <div
                className={`grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 ${
                  hasSidebar ? '2xl:grid-cols-5' : 'lg:grid-cols-5 2xl:grid-cols-6'
                }`}
              >
                {paged.items.map((item) => (
                  <PosterCard
                    key={item.id}
                    item={item}
                    onOpen={onOpenItem}
                    onQuickPlay={(it) => onWatchItem(it, it.resumeEpisode, it.resumeSeason)}
                    onQuickDownload={isAdmin ? onQuickDownload : undefined}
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
                  onClick={() => onQueryChange({ ...DEFAULT_COLLECTION_QUERY, sort: sortMode })}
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
