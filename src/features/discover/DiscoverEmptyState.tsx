import { SMALL_BUTTON_CLASS } from '../../components/ui/buttonClasses';
import { Pagination } from '../../components/ui/Pagination';

interface DiscoverLoadErrorProps {
  onRetry: () => void;
}

export function DiscoverLoadError({ onRetry }: DiscoverLoadErrorProps) {
  return (
    <div className="glass-panel flex flex-col items-center justify-center rounded-2xl px-6 py-16 text-center">
      <p className="text-sm font-medium text-zinc-200">Could not load titles right now</p>
      <div className="mt-4">
        <button type="button" onClick={onRetry} className={SMALL_BUTTON_CLASS}>
          Try Again
        </button>
      </div>
    </div>
  );
}

interface DiscoverEmptyStateProps {
  allAlreadyInLibrary: boolean;
  isSearching: boolean;
  isFiltered: boolean;
  page: number;
  totalPages: number;
  onPageChange: (page: number) => void;
  onShowAll: () => void;
  onClearSearch: () => void;
  onResetFilters: () => void;
}

export function DiscoverEmptyState({
  allAlreadyInLibrary,
  isSearching,
  isFiltered,
  page,
  totalPages,
  onPageChange,
  onShowAll,
  onClearSearch,
  onResetFilters,
}: DiscoverEmptyStateProps) {
  if (allAlreadyInLibrary) {
    return (
      <>
        <div className="glass-panel flex flex-col items-center justify-center rounded-2xl px-6 py-16 text-center">
          <p className="text-sm font-medium text-zinc-200">
            Everything on this page is already in your library
          </p>
          <div className="mt-4">
            <button type="button" onClick={onShowAll} className={SMALL_BUTTON_CLASS}>
              Show All
            </button>
          </div>
        </div>
        <Pagination page={page} totalPages={totalPages} onPageChange={onPageChange} />
      </>
    );
  }

  const message = !isSearching
    ? 'No titles match these filters'
    : isFiltered
      ? 'No titles match your search and filters'
      : 'No titles match your search';

  return (
    <div className="glass-panel flex flex-col items-center justify-center rounded-2xl px-6 py-16 text-center">
      <p className="text-sm font-medium text-zinc-200">{message}</p>
      <div className="mt-4 flex gap-2 empty:hidden">
        {isSearching && (
          <button type="button" onClick={onClearSearch} className={SMALL_BUTTON_CLASS}>
            Clear Search
          </button>
        )}
        {isFiltered && (
          <button type="button" onClick={onResetFilters} className={SMALL_BUTTON_CLASS}>
            Reset Filters
          </button>
        )}
      </div>
    </div>
  );
}
