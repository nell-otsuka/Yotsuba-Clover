import type { DiscoverSortMode } from '../../api/arrApi';
import { MediaFilterBar } from '../../components/ui/MediaFilterBar';
import { Pagination } from '../../components/ui/Pagination';
import { PosterCard } from '../../components/ui/PosterCard';
import { PosterGridSkeleton } from '../../components/ui/PosterGridSkeleton';
import { useDiscoverState } from '../../hooks/useDiscoverState';
import { useFeatures } from '../../hooks/useFeatures';
import type { Download, MediaItem } from '../../types';
import { CATEGORY_LABELS } from '../../utils/categories';
import type { DiscoverQuery, DiscoverTab } from '../../utils/routes';
import { DiscoverEmptyState, DiscoverLoadError } from './DiscoverEmptyState';
import { DiscoverSearchField } from './DiscoverSearchField';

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
  const state = useDiscoverState({
    query,
    onQueryChange,
    items,
    downloads,
    aniListConnected,
  });
  const { flags, handlers } = state;

  const searchField = (
    <DiscoverSearchField
      value={state.inputValue}
      onChange={state.setInputValue}
      onClear={handlers.onClearSearch}
    />
  );

  return (
    <div ref={state.gridTopRef} className="flex min-h-dvh flex-col gap-5 pb-14">
      <h1 className="sr-only">Discover</h1>
      <div className="flex flex-col gap-3">
        <MediaFilterBar<DiscoverTab, DiscoverSortMode>
          tabControl={{
            tabs: [
              { id: 'all', label: flags.isInLibraryMode || flags.isSearching ? 'All' : 'Trending' },
              ...categories.map((id) => ({ id, label: CATEGORY_LABELS[id] })),
            ],
            activeTab: query.tab,
            onSelectTab: handlers.onSelectTab,
          }}
          sortControl={{
            options: state.sortOptions,
            value: flags.sortMode,
            onSelect: handlers.onSelectSort,
            dir: query.dir,
            onSelectDir: handlers.onSelectSortDir,
            isChanged: flags.isSortChanged,
          }}
          libraryControl={{ value: query.library, onSelect: handlers.onSelectLibrary }}
          filterConfig={{
            show: flags.hasFilters,
            showList: flags.hasListFilter,
            isMoviesOnly: query.tab === 'movies',
          }}
          genres={state.effectiveGenres}
          filters={query}
          onChangeFilters={handlers.onChangeFilters}
          onReset={handlers.onReset}
          search={searchField}
        />
      </div>

      {state.loading ? (
        <PosterGridSkeleton className={GRID_COLUMNS} />
      ) : state.loadFailed ? (
        <DiscoverLoadError onRetry={state.onRetry} />
      ) : state.visible.length > 0 ? (
        <>
          <div className={`grid ${GRID_COLUMNS}`}>
            {state.visible.map((item) => (
              <PosterCard
                key={item.id}
                item={item}
                marksInstalled={!flags.isInLibraryMode}
                onOpen={onOpenItem}
                onWatch={onWatchItem}
                onDownload={isAdmin ? onDownload : undefined}
                onToggleInCatalog={isAdmin ? onToggleInCatalog : undefined}
              />
            ))}
          </div>
          <Pagination
            page={state.effectivePage}
            totalPages={state.effectiveTotalPages}
            onPageChange={handlers.onPageChange}
          />
        </>
      ) : (
        <DiscoverEmptyState
          allAlreadyInLibrary={state.allAlreadyInLibrary}
          isSearching={flags.isSearching}
          isFiltered={flags.isFiltered}
          page={state.effectivePage}
          totalPages={state.effectiveTotalPages}
          onPageChange={handlers.onPageChange}
          onShowAll={handlers.onShowAll}
          onClearSearch={handlers.onClearSearch}
          onResetFilters={handlers.onResetEmptyFilters}
        />
      )}
    </div>
  );
}
