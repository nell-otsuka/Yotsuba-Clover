import type { ReactNode } from 'react';
import { ArrowDownWideNarrow, ArrowUpNarrowWide } from 'lucide-react';
import type { DiscoverStatusFilter, ListStatusFilter, SortDirection } from '../../api/arrApi';
import { LIST_STATUSES, STATUS_LABELS } from '../../utils/anilist';
import type { DiscoverLibraryFilter, MediaFilters } from '../../utils/mediaFilters';
import { FilterButton, FilterField, SegmentedFilter } from './FilterButton';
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

const INLINE_LIBRARY_OPTIONS: { value: DiscoverLibraryFilter; label: string }[] = [
  { value: 'all', label: 'All Titles' },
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

export interface MediaFilterTabsProps<T extends string> {
  tabs: FilterBarTab<T>[];
  activeTab: T;
  onSelectTab: (tab: T) => void;
}

export interface MediaFilterSortProps<S extends string> {
  options: SortOption<S>[];
  value: S;
  onSelect: (sort: S) => void;
  dir: SortDirection;
  onSelectDir: (dir: SortDirection) => void;
  isChanged: boolean;
}

export interface MediaFilterLibraryProps {
  value: DiscoverLibraryFilter;
  onSelect: (library: DiscoverLibraryFilter) => void;
}

export interface MediaFilterConfig {
  show?: boolean;
  showList?: boolean;
  isMoviesOnly?: boolean;
  firstYear?: number;
}

export interface MediaFilterBarProps<T extends string, S extends string> {
  tabControl: MediaFilterTabsProps<T>;
  sortControl: MediaFilterSortProps<S>;
  libraryControl?: MediaFilterLibraryProps;
  filterConfig?: MediaFilterConfig;
  genres: string[];
  filters: MediaFilters;
  onChangeFilters: (patch: Partial<MediaFilters>) => void;
  onReset: () => void;
  search?: ReactNode;
}

function countActiveFilters(
  library: DiscoverLibraryFilter,
  showFilters: boolean,
  showListFilter: boolean,
  filters: MediaFilters,
  isSortChanged: boolean
): number {
  return [
    library !== 'all',
    showFilters && filters.genre !== 'All',
    showFilters && filters.season !== 'all',
    showFilters && filters.release !== 'all',
    showFilters && showListFilter && filters.list !== 'all',
    showFilters && isSortChanged,
  ].filter(Boolean).length;
}

function FilterTabs<T extends string>({ tabs, activeTab, onSelectTab }: MediaFilterTabsProps<T>) {
  return (
    <TabStrip label="Filter tabs">
      {tabs.map((tab) => {
        const active = activeTab === tab.id;
        return (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={active}
            tabIndex={active ? 0 : -1}
            onClick={() => onSelectTab(tab.id)}
            className={`flex items-center justify-center gap-1 whitespace-nowrap rounded-lg px-2 py-1.5 text-xs font-semibold transition-colors sm:gap-1.5 sm:px-3 ${
              active ? 'bg-accent text-accent-fg' : 'text-zinc-400 hover:text-zinc-100'
            }`}
          >
            <span>{tab.label}</span>
            {tab.count !== undefined && (
              <span
                className={`text-[10px] tabular-nums ${
                  active ? 'opacity-75' : 'text-zinc-400'
                }`}
              >
                {tab.count}
              </span>
            )}
          </button>
        );
      })}
    </TabStrip>
  );
}

function FilterSortField<S extends string>({
  options,
  value,
  onSelect,
  dir,
  onSelectDir,
}: MediaFilterSortProps<S>) {
  const directions = options.find((option) => option.value === value)?.directions;
  const dirLabel = directions ? (dir === 'asc' ? directions[0] : directions[1]) : undefined;

  return (
    <FilterField label="Sort By">
      <div className="flex items-center gap-2">
        <div className="min-w-0 flex-1">
          <SelectMenu
            isField
            ariaLabel="Sort By"
            align="left"
            value={value}
            options={options.map(({ value: optValue, label }) => ({ value: optValue, label }))}
            onChange={onSelect}
          />
        </div>
        {directions && dirLabel && (
          <button
            type="button"
            onClick={() => onSelectDir(dir === 'asc' ? 'desc' : 'asc')}
            aria-label={dirLabel}
            title={dirLabel}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-surface-field text-zinc-200 transition-colors hover:border-white/20 hover:bg-white/[0.06] hover:text-white pointer-coarse:h-10 pointer-coarse:w-10"
          >
            {dir === 'asc' ? (
              <ArrowUpNarrowWide className="h-4 w-4" />
            ) : (
              <ArrowDownWideNarrow className="h-4 w-4" />
            )}
          </button>
        )}
      </div>
    </FilterField>
  );
}

interface FilterPanelContentProps<S extends string> {
  count: number;
  isIconOnPhones: boolean;
  sortControl: MediaFilterSortProps<S>;
  libraryControl?: MediaFilterLibraryProps;
  showListFilter: boolean;
  isMoviesOnly: boolean;
  firstYear: number;
  shownGenres: string[];
  filters: MediaFilters;
  onChangeFilters: (patch: Partial<MediaFilters>) => void;
  onReset: () => void;
}

function FilterPanelContent<S extends string>({
  count,
  isIconOnPhones,
  sortControl,
  libraryControl,
  showListFilter,
  isMoviesOnly,
  firstYear,
  shownGenres,
  filters,
  onChangeFilters,
  onReset,
}: FilterPanelContentProps<S>) {
  return (
    <FilterButton count={count} onReset={onReset} isIconOnPhones={isIconOnPhones} panelWidth={400}>
      <FilterSortField {...sortControl} />

      {libraryControl && (
        <SegmentedFilter
          label="Library"
          options={LIBRARY_OPTIONS}
          value={libraryControl.value}
          columnsClass="grid-cols-3"
          onChange={libraryControl.onSelect}
        />
      )}
      <SegmentedFilter
        label="Status"
        options={isMoviesOnly ? MOVIE_STATUS_OPTIONS : STATUS_OPTIONS}
        value={filters.release}
        columnsClass={isMoviesOnly ? 'grid-cols-2' : 'grid-cols-2 min-[380px]:grid-cols-4'}
        onChange={(release) => onChangeFilters({ release })}
      />
      <FilterField label="Genre">
        <SelectMenu
          isField
          searchable
          ariaLabel="Genre"
          align="left"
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
            ariaLabel="AniList Status"
            align="left"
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
    </FilterButton>
  );
}

export function MediaFilterBar<T extends string, S extends string>({
  tabControl,
  sortControl,
  libraryControl,
  filterConfig,
  genres,
  filters,
  onChangeFilters,
  onReset,
  search,
}: MediaFilterBarProps<T, S>) {
  const showFilters = filterConfig?.show ?? true;
  const showListFilter = filterConfig?.showList ?? false;
  const isMoviesOnly = filterConfig?.isMoviesOnly ?? false;
  const firstYear = filterConfig?.firstYear ?? 1950;
  const library = libraryControl?.value ?? 'all';
  const count = countActiveFilters(
    library,
    showFilters,
    showListFilter,
    filters,
    sortControl.isChanged
  );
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
      <FilterTabs {...tabControl} />

      <div className={`flex items-center gap-2 ${search ? 'sm:flex-1 sm:justify-end' : ''}`}>
        {search}
        {showFilters ? (
          <FilterPanelContent
            count={count}
            isIconOnPhones={!search}
            sortControl={sortControl}
            libraryControl={libraryControl}
            showListFilter={showListFilter}
            isMoviesOnly={isMoviesOnly}
            firstYear={firstYear}
            shownGenres={shownGenres}
            filters={filters}
            onChangeFilters={onChangeFilters}
            onReset={onReset}
          />
        ) : (
          libraryControl && (
            <SelectMenu<DiscoverLibraryFilter>
              ariaLabel="Library"
              value={libraryControl.value}
              options={INLINE_LIBRARY_OPTIONS}
              onChange={libraryControl.onSelect}
            />
          )
        )}
      </div>
    </div>
  );
}
