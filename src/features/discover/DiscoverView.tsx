import type { DiscoverSortMode } from '../../api/arrApi';
import { MediaFilterBar } from '../../components/ui/MediaFilterBar';
import { Pagination } from '../../components/ui/Pagination';
import { PosterCard } from '../../components/ui/PosterCard';
import { PosterGridSkeleton } from '../../components/ui/PosterGridSkeleton';
import { useAnimeCards } from '../../hooks/useAnimeCards';
import { useDiscoverState } from '../../hooks/useDiscoverState';
import { useFeatures } from '../../hooks/useFeatures';
import type { NotifyFn } from '../../hooks/useToasts';
import type { CategoryTab, Download, MediaItem } from '../../types';
import { CATEGORY_LABELS } from '../../utils/categories';
import type { DiscoverQuery } from '../../utils/routes';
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
  onToggleInCatalog: (item: MediaItem) => Promise<void> | void;
  notify: NotifyFn;
}

const GRID_COLUMNS =
  'grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 2xl:grid-cols-6';

export function DiscoverView({
  query: address,
  onQueryChange,
  isAdmin,
  items,
  downloads,
  aniListConnected,
  onOpenItem,
  onWatchItem,
  onDownload,
  onToggleInCatalog,
  notify,
}: DiscoverViewProps) {
  const { categories } = useFeatures();
  const state = useDiscoverState({
    query: address,
    categories,
    onQueryChange,
    items,
    downloads,
    aniListConnected,
  });
  const { query, flags, handlers } = state;
  const cards = useAnimeCards(
    items,
    { onOpenItem, onWatchItem, onDownload, onToggleInCatalog },
    notify
  );

  const searchField = (
    <DiscoverSearchField
      value={state.inputValue}
      onChange={state.setInputValue}
      onClear={handlers.onClearSearch}
      onSearch={state.onSearch}
    />
  );

  return (
    <div ref={state.gridTopRef} className="flex min-h-dvh flex-col gap-5 pb-14">
      <h1 className="sr-only">Discover</h1>
      <div className="flex flex-col gap-3">
        <MediaFilterBar<CategoryTab, DiscoverSortMode>
          tabControl={{
            tabs: categories.map((id) => ({ id, label: CATEGORY_LABELS[id] })),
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
            showList: flags.hasListFilter,
            isMoviesOnly: query.tab === 'movies',
          }}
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
                item={cards.show(item)}
                marksInstalled={!flags.isInLibraryMode}
                onOpen={onOpenItem}
                onWatch={cards.onWatch}
                onDownload={isAdmin ? cards.onDownload : undefined}
                onToggleInCatalog={isAdmin && cards.canToggle(item) ? cards.onToggle : undefined}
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
