import type { RefObject } from 'react';
import { Compass } from 'lucide-react';
import type { SortDirection } from '../../api/arrApi';
import { SMALL_BUTTON_CLASS } from '../../components/ui/buttonClasses';
import { MediaFilterBar } from '../../components/ui/MediaFilterBar';
import type { SortOption } from '../../components/ui/MediaFilterBar';
import { Pagination } from '../../components/ui/Pagination';
import { PosterCard } from '../../components/ui/PosterCard';
import { PosterGridSkeleton } from '../../components/ui/PosterGridSkeleton';
import type { MediaItem } from '../../types';
import type { LibrarySortMode, LibraryStatusFilter, MediaFilters } from '../../utils/mediaFilters';
import type { CollectionQuery } from '../../utils/routes';

const GRID_COLUMNS =
  'grid-cols-2 gap-3.5 sm:grid-cols-3 sm:gap-4 md:grid-cols-4 lg:grid-cols-5 2xl:grid-cols-6';

const COLLECTION_SORT_OPTIONS: SortOption<LibrarySortMode>[] = [
  { value: 'added', label: 'Date Added', directions: ['Oldest First', 'Newest First'] },
  { value: 'year', label: 'Release Date', directions: ['Oldest First', 'Newest First'] },
  { value: 'rating', label: 'Rating', directions: ['Lowest First', 'Highest First'] },
  { value: 'size', label: 'File Size', directions: ['Smallest First', 'Largest First'] },
  { value: 'title', label: 'Title', directions: ['A to Z', 'Z to A'] },
];

export interface CategoryHomeGridFlags {
  isCollectionEmpty: boolean;
  isListWaiting: boolean;
  hasListFilter: boolean;
  isMoviesOnly: boolean;
  isAdmin: boolean;
  showDiscoverAction: boolean;
}

export interface CategoryHomeGridListing {
  genres: string[];
  firstYear: number;
  counts: { all: number; ready: number; saved: number };
  paged: { items: MediaItem[]; page: number; totalPages: number };
}

export interface CategoryHomeGridHandlers {
  onSelectTab: (status: LibraryStatusFilter) => void;
  onSelectSort: (sort: LibrarySortMode) => void;
  onSelectSortDir: (dir: SortDirection) => void;
  onChangeFilters: (patch: Partial<MediaFilters>) => void;
  onReset: () => void;
  onResetEmptyFilters: () => void;
  onPageChange: (page: number) => void;
}

export interface CategoryHomeGridActions {
  onOpenItem: (item: MediaItem) => void;
  onWatchItem: (item: MediaItem) => void;
  onDownload: (item: MediaItem) => void;
  onGoToDiscover: () => void;
}

export interface CategoryHomeGridProps {
  gridTopRef: RefObject<HTMLDivElement | null>;
  query: CollectionQuery;
  flags: CategoryHomeGridFlags;
  listing: CategoryHomeGridListing;
  handlers: CategoryHomeGridHandlers;
  actions: CategoryHomeGridActions;
}

function CollectionEmptyCard({
  message,
  action,
}: {
  message: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="glass-panel flex flex-col items-center justify-center rounded-2xl px-6 py-16 text-center">
      <p className="text-sm font-medium text-zinc-200">{message}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

function EmptyCollectionState({
  showDiscoverAction,
  onGoToDiscover,
}: {
  showDiscoverAction: boolean;
  onGoToDiscover: () => void;
}) {
  return (
    <CollectionEmptyCard
      message="Nothing Here Yet"
      action={
        showDiscoverAction ? (
          <button type="button" onClick={onGoToDiscover} className={SMALL_BUTTON_CLASS}>
            <Compass className="h-3.5 w-3.5 text-zinc-400" />
            Open Discover
          </button>
        ) : undefined
      }
    />
  );
}

function CollectionFilteredEmpty({ onReset }: { onReset: () => void }) {
  return (
    <CollectionEmptyCard
      message="No titles match these filters"
      action={
        <button type="button" onClick={onReset} className={SMALL_BUTTON_CLASS}>
          Reset Filters
        </button>
      }
    />
  );
}

export function CategoryHomeGrid({
  gridTopRef,
  query,
  flags,
  listing,
  handlers,
  actions,
}: CategoryHomeGridProps) {
  const { isCollectionEmpty, isListWaiting, hasListFilter, isMoviesOnly, isAdmin, showDiscoverAction } =
    flags;
  const { genres, firstYear, counts, paged } = listing;
  const showFilterBar = !isCollectionEmpty && !isListWaiting;

  return (
    // At least one screen high, so a filter that leaves few titles does not move the page
    <div
      ref={gridTopRef}
      className={`flex flex-col gap-4 ${isCollectionEmpty ? '' : 'min-h-dvh'}`}
    >
      {isListWaiting && (
        <div className="h-9.5 animate-pulse rounded-xl bg-white/[0.03] pointer-coarse:h-10" />
      )}
      {showFilterBar && (
        <MediaFilterBar<LibraryStatusFilter, LibrarySortMode>
          tabControl={{
            tabs: [
              { id: 'all', label: 'All', count: counts.all },
              { id: 'ready', label: 'Installed', count: counts.ready },
              { id: 'saved', label: 'Not Installed', count: counts.saved },
            ],
            activeTab: query.status,
            onSelectTab: handlers.onSelectTab,
          }}
          sortControl={{
            options: COLLECTION_SORT_OPTIONS,
            value: query.sort,
            onSelect: handlers.onSelectSort,
            dir: query.dir,
            onSelectDir: handlers.onSelectSortDir,
            isChanged: query.sort !== 'added' || query.dir !== 'desc',
          }}
          filterConfig={{
            showList: hasListFilter,
            isMoviesOnly,
            firstYear,
          }}
          genres={genres}
          filters={query}
          onChangeFilters={handlers.onChangeFilters}
          onReset={handlers.onReset}
        />
      )}

      {isListWaiting ? (
        <PosterGridSkeleton className={GRID_COLUMNS} />
      ) : isCollectionEmpty ? (
        <EmptyCollectionState
          showDiscoverAction={showDiscoverAction}
          onGoToDiscover={actions.onGoToDiscover}
        />
      ) : paged.items.length > 0 ? (
        <>
          <div className={`grid ${GRID_COLUMNS}`}>
            {paged.items.map((item) => (
              <PosterCard
                key={item.id}
                item={item}
                onOpen={actions.onOpenItem}
                onWatch={actions.onWatchItem}
                onDownload={isAdmin ? actions.onDownload : undefined}
              />
            ))}
          </div>
          <Pagination
            page={paged.page}
            totalPages={paged.totalPages}
            onPageChange={handlers.onPageChange}
          />
        </>
      ) : (
        <CollectionFilteredEmpty onReset={handlers.onResetEmptyFilters} />
      )}
    </div>
  );
}
