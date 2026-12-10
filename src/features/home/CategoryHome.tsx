import { useEffect, useMemo, useState } from 'react';
import { PosterCard } from '../../components/ui/PosterCard';
import { CategoryTab, MediaItem, ScheduleEvent } from '../../types';
import {
  extractTopGenres,
  filterAndSortLibrary,
  getHeroSlides,
  getLibraryItems,
  LibrarySortMode,
  LibraryStatusFilter,
} from '../../utils/mediaFilters';
import { ComingSoonCard } from './ComingSoonCard';
import { ContinueWatchingCard } from './ContinueWatchingCard';
import { HeroCarousel } from './HeroCarousel';

interface CategoryHomeProps {
  category: CategoryTab;
  isAdmin: boolean;
  items: MediaItem[];
  allItems: MediaItem[];
  schedule: ScheduleEvent[];
  onOpenItem: (item: MediaItem) => void;
  onWatchItem: (item: MediaItem, epNumber?: number, seasonNumber?: number) => void;
  onQuickDownload: (item: MediaItem) => void;
  onOpenReleases: (item: MediaItem) => void;
  onSwapTorrent: (item: MediaItem) => void;
  onGoToDiscover: () => void;
  onGoToSchedule: () => void;
}

export function CategoryHome({
  category,
  isAdmin,
  items,
  allItems,
  schedule,
  onOpenItem,
  onWatchItem,
  onQuickDownload,
  onOpenReleases,
  onSwapTorrent,
  onGoToDiscover,
  onGoToSchedule,
}: CategoryHomeProps) {
  const [heroIndex, setHeroIndex] = useState(0);
  const [selectedGenre, setSelectedGenre] = useState('All');
  const [statusFilter, setStatusFilter] = useState<LibraryStatusFilter>('all');
  const [sortMode, setSortMode] = useState<LibrarySortMode>('recent');

  useEffect(() => {
    setHeroIndex(0);
    setSelectedGenre('All');
    setStatusFilter('all');
  }, [category]);

  const libraryItems = useMemo(() => getLibraryItems(items), [items]);
  const heroSlides = useMemo(() => getHeroSlides(libraryItems, items), [libraryItems, items]);
  const genres = useMemo(() => extractTopGenres(libraryItems), [libraryItems]);
  const filteredItems = useMemo(
    () => filterAndSortLibrary(libraryItems, statusFilter, selectedGenre, sortMode),
    [libraryItems, statusFilter, selectedGenre, sortMode]
  );

  const counts = useMemo(
    () => ({
      all: libraryItems.length,
      ready: libraryItems.filter((i) => i.libraryStatus === 'ready').length,
      saved: libraryItems.filter((i) => i.libraryStatus === 'saved').length,
    }),
    [libraryItems]
  );

  const continueWatching = useMemo(() => {
    const inCat = libraryItems.filter((i) => i.libraryStatus === 'ready' && i.resumeMinutes);
    return inCat.length > 0
      ? inCat
      : allItems.filter((i) => i.libraryStatus === 'ready' && i.resumeMinutes).slice(0, 3);
  }, [libraryItems, allItems]);

  const upcomingSchedule = useMemo(() => {
    const catSched = schedule.filter((s) => s.category === category);
    return (catSched.length > 0 ? catSched : schedule).slice(0, 4);
  }, [schedule, category]);

  return (
    <div className="flex flex-col gap-6 pb-14">
      <HeroCarousel
        slides={heroSlides}
        activeIndex={heroIndex}
        isAdmin={isAdmin}
        onPrev={() =>
          setHeroIndex((idx) => (idx - 1 + heroSlides.length) % Math.max(1, heroSlides.length))
        }
        onNext={() => setHeroIndex((idx) => (idx + 1) % Math.max(1, heroSlides.length))}
        onWatch={onWatchItem}
        onOpen={onOpenItem}
        onQuickDownload={onQuickDownload}
        onOpenReleases={onOpenReleases}
        onSwapTorrent={onSwapTorrent}
      />

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[1fr_300px]">
        <div className="flex flex-col gap-4">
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
                  className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-all ${
                    statusFilter === pill.id
                      ? 'bg-accent text-accent-fg font-semibold'
                      : 'text-zinc-400 hover:text-zinc-100'
                  }`}
                >
                  <span>{pill.label}</span>
                  <span
                    className={`text-[10px] ${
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
                  <select
                    aria-label="Filter by genre"
                    value={selectedGenre}
                    onChange={(e) => setSelectedGenre(e.target.value)}
                    className="rounded-xl border border-white/10 bg-[#0e0e13] px-3 py-1.5 text-xs font-medium text-zinc-200 outline-none focus:border-white/25"
                  >
                    {genres.map((g) => (
                      <option key={g} value={g}>
                        {g}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="flex items-center gap-2">
                <span className="text-zinc-500">Sort</span>
                <select
                  aria-label="Sort library"
                  value={sortMode}
                  onChange={(e) => setSortMode(e.target.value as LibrarySortMode)}
                  className="rounded-xl border border-white/10 bg-[#0e0e13] px-3 py-1.5 text-xs font-medium text-zinc-200 outline-none focus:border-white/25"
                >
                  <option value="recent">Library Priority</option>
                  <option value="rating">Top Rated</option>
                  <option value="year">Newest Year</option>
                  <option value="title">A – Z</option>
                </select>
              </div>
            </div>
          </div>

          {filteredItems.length > 0 ? (
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 2xl:grid-cols-5">
              {filteredItems.map((item) => (
                <PosterCard
                  key={item.id}
                  item={item}
                  onOpen={onOpenItem}
                  onQuickPlay={(it) => onWatchItem(it, it.resumeEpisode, it.resumeSeason)}
                  onQuickDownload={isAdmin ? onQuickDownload : undefined}
                />
              ))}
            </div>
          ) : (
            <div className="glass-panel flex flex-col items-center justify-center rounded-2xl px-6 py-16 text-center">
              <p className="text-sm font-medium text-zinc-200">No titles match these filters</p>
              <div className="mt-4 flex items-center gap-2">
                <button
                  onClick={() => {
                    setSelectedGenre('All');
                    setStatusFilter('all');
                  }}
                  className="glass-pill rounded-xl px-3.5 py-1.5 text-xs font-medium text-zinc-200"
                >
                  Reset Filters
                </button>
                {isAdmin && (
                  <button
                    onClick={onGoToDiscover}
                    className="bg-accent text-accent-fg rounded-xl px-3.5 py-1.5 text-xs font-semibold"
                  >
                    Open Discover
                  </button>
                )}
              </div>
            </div>
          )}
        </div>

        <aside className="flex flex-col gap-5">
          <ContinueWatchingCard
            items={continueWatching}
            onOpen={onOpenItem}
            onResume={onWatchItem}
          />
          <ComingSoonCard
            events={upcomingSchedule}
            allItems={allItems}
            onOpenItem={onOpenItem}
            onGoToSchedule={onGoToSchedule}
          />
        </aside>
      </div>
    </div>
  );
}
