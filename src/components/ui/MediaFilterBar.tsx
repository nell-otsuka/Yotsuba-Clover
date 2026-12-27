import { ReactNode } from 'react';
import { DiscoverStatusFilter, ListStatusFilter, SortDirection } from '../../api/arrApi';
import { LIST_STATUSES, STATUS_LABELS } from '../../utils/anilist';
import { DiscoverLibraryFilter, MediaFilters } from '../../utils/mediaFilters';
import { FilterButton, FilterField, FilterSection, SegmentedFilter } from './FilterButton';
import { SeasonFilter } from './SeasonFilter';
import { SelectMenu } from './SelectMenu';
import { TabStrip } from './TabStrip';

export interface FilterBarTab<T extends string> {
  id: T;
  label: string;
  count?: number;
}

export interface SortOption<S extends string> {
  value: S;
  label: string;
  /** What the two directions are called, up and down. */
  directions?: [string, string];
}

const LIBRARY_OPTIONS: { value: DiscoverLibraryFilter; label: string }[] = [
  { value: 'all', label: 'Any' },
  { value: 'not-in-library', label: 'Not in Library' },
  { value: 'in-library', label: 'In Library' },
];

const STATUS_OPTIONS: { value: DiscoverStatusFilter; label: string }[] = [
  { value: 'all', label: 'Any' },
  { value: 'upcoming', label: 'Upcoming' },
  { value: 'releasing', label: 'Releasing' },
  { value: 'finished', label: 'Finished' },
];

const MOVIE_STATUS_OPTIONS: typeof STATUS_OPTIONS = [
  { value: 'all', label: 'Any' },
  { value: 'upcoming', label: 'Upcoming' },
  { value: 'releasing', label: 'Just Released' },
  { value: 'finished', label: 'Released' },
];

const LIST_OPTIONS: { value: ListStatusFilter; label: string }[] = [
  { value: 'all', label: 'Any' },
  ...LIST_STATUSES.map((value) => ({ value, label: STATUS_LABELS[value] })),
];

interface MediaFilterBarProps<T extends string, S extends string> {
  tabs: FilterBarTab<T>[];
  activeTab: T;
  onSelectTab: (tab: T) => void;
  /** Only where titles are listed that are not in the library. */
  library?: DiscoverLibraryFilter;
  onSelectLibrary?: (library: DiscoverLibraryFilter) => void;
  /** Hides the other filters and the sorting where the list has none. */
  showFilters?: boolean;
  /** Only for anime, and with an AniList account. */
  showListFilter?: boolean;
  /** Movies come out on one day, so their statuses have other names. */
  isMoviesOnly?: boolean;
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
  /** The order is not the one the list starts with. */
  isSortChanged: boolean;
  onReset: () => void;
  /** The search field, beside the filters. */
  search?: ReactNode;
}

export function MediaFilterBar<T extends string, S extends string>({
  tabs,
  activeTab,
  onSelectTab,
  library = 'all',
  onSelectLibrary,
  showFilters = true,
  showListFilter = false,
  isMoviesOnly = false,
  genres,
  filters,
  onChangeFilters,
  firstYear = 1950,
  sortOptions,
  sortValue,
  onSelectSort,
  sortDir,
  onSelectSortDir,
  isSortChanged,
  onReset,
  search,
}: MediaFilterBarProps<T, S>) {
  const directions = sortOptions.find((option) => option.value === sortValue)?.directions;
  const count = [
    library !== 'all',
    showFilters && filters.genre !== 'All',
    showFilters && filters.season !== 'all',
    showFilters && filters.release !== 'all',
    showFilters && showListFilter && filters.list !== 'all',
    showFilters && isSortChanged,
  ].filter(Boolean).length;
  // The genre in the address may be missing in this list
  const shownGenres = [...new Set(['All', ...genres, filters.genre])];

  return (
    <div
      className={
        search
          ? 'flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between'
          : 'flex items-center justify-between gap-2'
      }
    >
      <TabStrip>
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
      </TabStrip>

      <div className={`flex items-center gap-2 ${search ? 'sm:flex-1 sm:justify-end' : ''}`}>
        {search}
        <FilterButton mode="modal" count={count} onReset={onReset} isIconOnPhones={!search}>
          {showFilters ? (
            <>
              <FilterSection title="Sort">
                <div
                  className={`grid grid-cols-1 gap-2 ${
                    directions ? 'sm:grid-cols-[minmax(0,1fr)_auto]' : ''
                  }`}
                >
                  <SelectMenu
                    isField
                    isTall
                    ariaLabel="Sort By"
                    align="left"
                    isActive={isSortChanged}
                    value={sortValue}
                    options={sortOptions.map(({ value, label }) => ({ value, label }))}
                    onChange={onSelectSort}
                  />
                  {directions && (
                    <div
                      role="group"
                      aria-label="Sort Direction"
                      className="grid h-10 shrink-0 grid-cols-2 gap-1 rounded-xl border border-white/[0.08] bg-black/45 p-1"
                    >
                      {(['asc', 'desc'] as const).map((dir, i) => {
                        const selected = dir === sortDir;
                        return (
                          <button
                            key={dir}
                            type="button"
                            aria-pressed={selected}
                            onClick={() => onSelectSortDir(dir)}
                            className={`flex h-full min-w-0 items-center justify-center whitespace-nowrap rounded-lg px-2.5 text-xs font-medium transition-colors ${
                              selected
                                ? 'bg-white/[0.12] text-white shadow-sm'
                                : 'text-zinc-400 hover:bg-white/[0.05] hover:text-zinc-100'
                            }`}
                          >
                            {directions[i]}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              </FilterSection>

              <FilterSection title="Filter" divided>
                {onSelectLibrary && (
                  <SegmentedFilter
                    label="Library"
                    options={LIBRARY_OPTIONS}
                    value={library}
                    defaultValue="all"
                    columnsClass="grid-cols-3"
                    onChange={onSelectLibrary}
                  />
                )}
                <SegmentedFilter
                  label="Status"
                  options={isMoviesOnly ? MOVIE_STATUS_OPTIONS : STATUS_OPTIONS}
                  value={filters.release}
                  defaultValue="all"
                  columnsClass={
                    isMoviesOnly ? 'grid-cols-2 sm:grid-cols-4' : 'grid-cols-2 min-[380px]:grid-cols-4'
                  }
                  onChange={(release) => onChangeFilters({ release })}
                />
                <FilterField label="Genre">
                  <SelectMenu
                    isField
                    isTall
                    searchable
                    ariaLabel="Genre"
                    align="left"
                    isActive={filters.genre !== 'All'}
                    value={filters.genre}
                    options={shownGenres.map((value) => ({
                      value,
                      label: value === 'All' ? 'Any Genre' : value,
                    }))}
                    onChange={(genre) => onChangeFilters({ genre })}
                  />
                </FilterField>
                {showListFilter && (
                  <FilterField label="AniList Status">
                    <SelectMenu
                      isField
                      isTall
                      ariaLabel="AniList Status"
                      align="left"
                      isActive={filters.list !== 'all'}
                      value={filters.list}
                      options={LIST_OPTIONS}
                      onChange={(list) => onChangeFilters({ list })}
                    />
                  </FilterField>
                )}
                <SeasonFilter
                  value={filters.season}
                  onChange={(season) => onChangeFilters({ season })}
                  firstYear={firstYear}
                />
              </FilterSection>
            </>
          ) : (
            onSelectLibrary && (
              <SegmentedFilter
                label="Library"
                options={LIBRARY_OPTIONS}
                value={library}
                defaultValue="all"
                columnsClass="grid-cols-3"
                onChange={onSelectLibrary}
              />
            )
          )}
        </FilterButton>
      </div>
    </div>
  );
}
