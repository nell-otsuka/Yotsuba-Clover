import type { MarkChoice } from '../../api/libraryApi';
import { CardRowSkeleton } from '../../components/ui/CardRowSkeleton';
import { useCategoryHomeState } from '../../hooks/useCategoryHomeState';
import type { MediaItem, ScheduleEvent } from '../../types';
import type { Collection } from '../../utils/collections';
import type { CollectionQuery } from '../../utils/routes';
import { CategoryHomeGrid } from './CategoryHomeGrid';
import { ComingSoonCard } from './ComingSoonCard';
import { ContinueWatchingCard } from './ContinueWatchingCard';
import { HeroCarousel } from './HeroCarousel';

export interface CategoryHomePermissions {
  isAdmin: boolean;
  canViewAdmin: boolean;
  aniListConnected: boolean;
}

export interface CategoryHomeSchedule {
  events: ScheduleEvent[];
  isLoading: boolean;
}

export interface CategoryHomeActions {
  onOpenItem: (item: MediaItem) => void;
  onOpenUnknown?: (mediaId: string) => void;
  onWatchItem: (item: MediaItem) => void;
  onMark: (item: MediaItem, choice: MarkChoice) => void;
  onLeaveContinueWatching: (item: MediaItem) => void;
  onDownload: (item: MediaItem) => void;
  onGoToDiscover: () => void;
  onGoToSchedule: () => void;
}

export interface CategoryHomeProps {
  collection: Collection;
  query: CollectionQuery;
  onQueryChange: (next: CollectionQuery) => void;
  bannerRotationSec: number;
  items: MediaItem[];
  allItems: MediaItem[];
  loading?: boolean;
  permissions: CategoryHomePermissions;
  scheduleState: CategoryHomeSchedule;
  actions: CategoryHomeActions;
}

export function CategoryHome({
  collection,
  query,
  onQueryChange,
  bannerRotationSec,
  items,
  allItems,
  loading = false,
  permissions,
  scheduleState,
  actions,
}: CategoryHomeProps) {
  const { discover, heroIndex, setHeroIndex, gridTopRef, listing, rows, handlers } =
    useCategoryHomeState({
      collection,
      query,
      onQueryChange,
      items,
      allItems,
      aniListConnected: permissions.aniListConnected,
      schedule: scheduleState.events,
      isScheduleLoading: scheduleState.isLoading,
      loading,
    });

  return (
    <div className="flex flex-col gap-7 pb-14 sm:gap-9">
      {listing.heroSlides.length === 0 && <h1 className="sr-only">{collection.name}</h1>}
      {rows.isFirstLoad && (
        <div className="-mx-3.5 -mt-[72px] h-[508px] animate-pulse bg-white/[0.03] sm:-mx-7 sm:-mt-[88px] sm:h-[520px] lg:h-[clamp(504px,68vh,720px)]" />
      )}
      <HeroCarousel
        slides={listing.heroSlides}
        activeIndex={heroIndex}
        bannerRotationSec={bannerRotationSec}
        onSelect={setHeroIndex}
        onWatch={actions.onWatchItem}
        onOpen={actions.onOpenItem}
      />

      <ContinueWatchingCard
        items={rows.continueWatching}
        onOpen={actions.onOpenItem}
        onWatch={actions.onWatchItem}
        onMark={actions.onMark}
        onLeave={actions.onLeaveContinueWatching}
      />
      {rows.isFirstLoad && rows.lastRows?.watching && (
        <CardRowSkeleton title="Continue Watching" kind="video" />
      )}
      {scheduleState.isLoading && !rows.hasSoon && rows.lastRows?.soon && (
        <CardRowSkeleton title="Coming Soon" kind="event" />
      )}
      <ComingSoonCard
        events={rows.upcomingSchedule}
        allItems={allItems}
        onOpenItem={actions.onOpenItem}
        onOpenUnknown={actions.onOpenUnknown}
        onGoToSchedule={actions.onGoToSchedule}
      />

      <CategoryHomeGrid
        gridTopRef={gridTopRef}
        query={query}
        flags={{
          isCollectionEmpty: rows.isCollectionEmpty,
          isListWaiting: rows.isListWaiting,
          hasListFilter: listing.hasListFilter,
          isMoviesOnly: listing.isMoviesOnly,
          isAdmin: permissions.isAdmin,
          showDiscoverAction: permissions.canViewAdmin && discover,
        }}
        listing={{
          genres: listing.genres,
          firstYear: listing.firstYear,
          counts: listing.counts,
          paged: listing.paged,
        }}
        handlers={handlers}
        actions={{
          onOpenItem: actions.onOpenItem,
          onWatchItem: actions.onWatchItem,
          onDownload: actions.onDownload,
          onGoToDiscover: actions.onGoToDiscover,
        }}
      />
    </div>
  );
}
