import { ReactNode } from 'react';
import { ArrowDown, ArrowUp } from 'lucide-react';
import { DiscoverStatusFilter, SortDirection } from '../../api/arrApi';
import { MediaFilters } from '../../utils/mediaFilters';
import { SeasonMenu } from './SeasonMenu';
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

const STATUS_OPTIONS: { value: DiscoverStatusFilter; label: string }[] = [
  { value: 'all', label: 'Any Status' },
  { value: 'upcoming', label: 'Upcoming' },
  { value: 'releasing', label: 'Releasing' },
  { value: 'finished', label: 'Finished' },
];

interface MediaFilterBarProps<T extends string, S extends string> {
  tabs: FilterBarTab<T>[];
  activeTab: T;
  onSelectTab: (tab: T) => void;
  /** Hides the filters and the sorting where the list has none. */
  showFilters?: boolean;
  genres: string[];
  filters: MediaFilters;
  onChangeFilters: (patch: Partial<MediaFilters>) => void;
  /** The oldest year the season filter offers. */
  firstYear?: number;
  sortOptions: SortOption<S>[];
  sortValue: S;
  onSelectSort: (sort: S) => void;
  sortDir: SortDirection;
  onSelectSortDir: (dir: SortDirection) => void;
  sortAriaLabel?: string;
  /** Shown at the far right. On phones, it goes first. */
  trailing?: ReactNode;
}

export function MediaFilterBar<T extends string, S extends string>({
  tabs,
  activeTab,
  onSelectTab,
  showFilters = true,
  genres,
  filters,
  onChangeFilters,
  firstYear = 1950,
  sortOptions,
  sortValue,
  onSelectSort,
  sortDir,
  onSelectSortDir,
  sortAriaLabel = 'Sort titles',
  trailing,
}: MediaFilterBarProps<T, S>) {
  const genreOptions = genres.length > 0 ? genres : ['All'];
  return (
    <div className="flex flex-col items-stretch gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
      <div className="grid w-full auto-cols-fr grid-flow-col rounded-xl border border-white/[0.08] bg-white/[0.025] p-1 sm:flex sm:w-auto sm:items-center">
        {tabs.map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onSelectTab(tab.id)}
              className={`flex items-center justify-center gap-1 whitespace-nowrap rounded-lg px-2 py-1.5 text-xs font-semibold transition-colors sm:gap-1.5 sm:px-3 ${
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

      {(showFilters || trailing) && (
        <div
          className={`grid w-full grid-cols-2 items-center gap-2 text-xs sm:max-xl:[&_[aria-haspopup]]:w-full xl:flex xl:w-auto ${
            showFilters ? (trailing ? 'sm:grid-cols-3' : 'sm:grid-cols-4') : ''
          }`}
        >
          {showFilters && (
            <>
              <SelectMenu
                ariaLabel="Filter by genre"
                fullWidth
                align="left"
                value={filters.genre}
                options={genreOptions.map((g) => ({
                  value: g,
                  label: g === 'All' ? 'All Genres' : g,
                }))}
                onChange={(genre) => onChangeFilters({ genre })}
              />
              <SeasonMenu
                value={filters.season}
                onChange={(season) => onChangeFilters({ season })}
                firstYear={firstYear}
              />
              <SelectMenu<DiscoverStatusFilter>
                ariaLabel="Filter by release status"
                fullWidth
                align="left"
                value={filters.release}
                options={STATUS_OPTIONS}
                onChange={(release) => onChangeFilters({ release })}
              />
              <SelectMenu<S>
                ariaLabel={sortAriaLabel}
                fullWidth
                value={sortValue}
                options={sortOptions}
                onChange={onSelectSort}
                triggerSuffix={
                  sortDir === 'asc' ? (
                    <ArrowUp className="h-3 w-3 text-zinc-400" />
                  ) : (
                    <ArrowDown className="h-3 w-3 text-zinc-400" />
                  )
                }
                footer={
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
                }
              />
            </>
          )}

          {trailing}
        </div>
      )}
    </div>
  );
}
