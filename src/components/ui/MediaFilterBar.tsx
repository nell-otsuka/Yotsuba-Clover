import { ReactNode } from 'react';
import { ArrowDown, ArrowUp } from 'lucide-react';
import { SortDirection } from '../../api/arrApi';
import { SelectMenu } from './SelectMenu';

export interface FilterBarTab<T extends string> {
  id: T;
  label: string;
  count?: number;
}

export interface SortOption<S extends string> {
  value: S;
  label: string;
}

interface MediaFilterBarProps<T extends string, S extends string> {
  tabs: FilterBarTab<T>[];
  activeTab: T;
  onSelectTab: (tab: T) => void;
  genres?: string[];
  selectedGenre?: string;
  onSelectGenre?: (genre: string) => void;
  sortOptions?: SortOption<S>[];
  sortValue?: S;
  onSelectSort?: (sort: S) => void;
  sortDir?: SortDirection;
  onSelectSortDir?: (dir: SortDirection) => void;
  sortAriaLabel?: string;
  /** Shown at the far right, after Genre and Sort. */
  trailing?: ReactNode;
}

export function MediaFilterBar<T extends string, S extends string>({
  tabs,
  activeTab,
  onSelectTab,
  genres,
  selectedGenre = 'All',
  onSelectGenre,
  sortOptions,
  sortValue,
  onSelectSort,
  sortDir,
  onSelectSortDir,
  sortAriaLabel = 'Sort titles',
  trailing,
}: MediaFilterBarProps<T, S>) {
  const showGenres = Boolean(genres && genres.length > 1 && onSelectGenre);
  const showSort = Boolean(sortOptions && sortOptions.length > 0 && sortValue && onSelectSort);
  const showSortDir = Boolean(sortDir && onSelectSortDir);

  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex flex-wrap items-center rounded-xl border border-white/[0.08] bg-white/[0.025] p-1">
        {tabs.map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onSelectTab(tab.id)}
              className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                active ? 'bg-accent text-accent-fg' : 'text-zinc-400 hover:text-zinc-100'
              }`}
            >
              <span>{tab.label}</span>
              {tab.count !== undefined && (
                <span
                  className={`text-[10px] tabular-nums ${
                    active ? 'text-black/60' : 'text-zinc-600'
                  }`}
                >
                  {tab.count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {(showGenres || showSort || trailing) && (
        <div className="flex flex-wrap items-center gap-3 text-xs">
          {showGenres && genres && onSelectGenre && (
            <div className="flex items-center gap-2">
              <span className="text-zinc-500">Genre</span>
              <SelectMenu
                ariaLabel="Filter by genre"
                value={selectedGenre}
                options={genres.map((g) => ({ value: g, label: g }))}
                onChange={onSelectGenre}
              />
            </div>
          )}

          {showSort && sortOptions && sortValue && onSelectSort && (
            <div className="flex items-center gap-2">
              <span className="text-zinc-500">Sort</span>
              <SelectMenu<S>
                ariaLabel={sortAriaLabel}
                value={sortValue}
                options={sortOptions}
                onChange={onSelectSort}
                triggerSuffix={
                  showSortDir ? (
                    sortDir === 'asc' ? (
                      <ArrowUp className="h-3 w-3 text-zinc-400" />
                    ) : (
                      <ArrowDown className="h-3 w-3 text-zinc-400" />
                    )
                  ) : undefined
                }
                footer={
                  showSortDir && onSelectSortDir ? (
                    <div className="grid grid-cols-2 gap-1" role="group" aria-label="Sort direction">
                      <button
                        type="button"
                        aria-pressed={sortDir === 'asc'}
                        onClick={() => onSelectSortDir('asc')}
                        className={`inline-flex items-center justify-center gap-1 rounded-lg px-2 py-1.5 text-[11px] font-semibold transition-colors ${
                          sortDir === 'asc'
                            ? 'bg-accent text-accent-fg'
                            : 'text-zinc-400 hover:bg-white/10 hover:text-zinc-100'
                        }`}
                      >
                        <ArrowUp className="h-3 w-3" />
                        Asc
                      </button>
                      <button
                        type="button"
                        aria-pressed={sortDir === 'desc'}
                        onClick={() => onSelectSortDir('desc')}
                        className={`inline-flex items-center justify-center gap-1 rounded-lg px-2 py-1.5 text-[11px] font-semibold transition-colors ${
                          sortDir === 'desc'
                            ? 'bg-accent text-accent-fg'
                            : 'text-zinc-400 hover:bg-white/10 hover:text-zinc-100'
                        }`}
                      >
                        <ArrowDown className="h-3 w-3" />
                        Desc
                      </button>
                    </div>
                  ) : undefined
                }
              />
            </div>
          )}

          {trailing}
        </div>
      )}
    </div>
  );
}
