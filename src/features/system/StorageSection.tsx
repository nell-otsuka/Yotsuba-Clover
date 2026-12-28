import { useMemo } from 'react';
import { ChevronDown, ChevronUp, Search, X } from 'lucide-react';
import { SMALL_BUTTON_CLASS } from '../../components/ui/buttonClasses';
import { SelectMenu } from '../../components/ui/SelectMenu';
import { useFeatures } from '../../hooks/useFeatures';
import { useKeptState } from '../../hooks/useKeptState';
import type { MediaItem } from '../../types';
import type { Collection } from '../../utils/collections';
import { findCollection, isInCollection } from '../../utils/collections';
import { formatGB } from '../../utils/downloads';
import type { StoragePressureTone, StorageSortMode } from '../../utils/storage';
import {
  computeCategoryStorageBreakdown,
  filterAndSortStorageItems,
  formatStorageBytes,
  totalItemBytes,
} from '../../utils/storage';
import { Section } from '../downloads';
import { StorageBreakdownBar } from './StorageBreakdownBar';
import { StorageItemRow } from './StorageItemRow';

const DEFAULT_VISIBLE_ITEMS = 6;

const STORAGE_TONE_STYLES: Record<StoragePressureTone, { bar: string; readout: string }> = {
  neutral: { bar: 'bg-white/30', readout: 'text-zinc-300' },
  warning: { bar: 'bg-amber-400/80', readout: 'text-amber-300' },
  critical: { bar: 'bg-red-400/85', readout: 'text-red-300' },
};

/** Titles that are in no collection. */
const NO_COLLECTION = { id: '', name: 'Other Titles', color: 'bg-zinc-400' };

const SORT_OPTIONS: { value: StorageSortMode; label: string }[] = [
  { value: 'largest', label: 'Largest' },
  { value: 'smallest', label: 'Smallest' },
  { value: 'least-recently-watched', label: 'Least Recently Watched' },
];

interface StorageFiltersBarProps {
  filterValue: string;
  collectionOptions: { value: string; label: string }[];
  searchQuery: string;
  sortMode: StorageSortMode;
  onFilterChange: (value: string) => void;
  onSearchChange: (value: string) => void;
  onSortChange: (value: StorageSortMode) => void;
}

function StorageFiltersBar({
  filterValue,
  collectionOptions,
  searchQuery,
  sortMode,
  onFilterChange,
  onSearchChange,
  onSortChange,
}: StorageFiltersBarProps) {
  return (
    <div className="grid w-full grid-cols-1 gap-2 sm:flex sm:items-center">
      <div className="sm:w-auto sm:shrink-0">
        <SelectMenu
          ariaLabel="Collection"
          value={filterValue}
          options={collectionOptions}
          onChange={onFilterChange}
          align="left"
          fullWidth
        />
      </div>

      <div className="relative min-w-0 flex-1 sm:min-w-[10rem]">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => onSearchChange(e.target.value)}
          placeholder="Search titles..."
          aria-label="Search installed titles"
          autoComplete="off"
          data-lpignore="true"
          data-1p-ignore="true"
          className="h-8 w-full rounded-xl border border-white/10 bg-surface-field pl-9 pr-8 pointer-coarse:h-10 pointer-coarse:pr-10 text-xs text-zinc-100 outline-none transition-colors placeholder:text-zinc-500 focus:border-white/25"
        />
        {searchQuery && (
          <button
            type="button"
            onClick={() => onSearchChange('')}
            aria-label="Clear search"
            className="absolute right-0.5 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-md text-zinc-400 transition-colors hover:text-white pointer-coarse:h-9 pointer-coarse:w-9"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      <div className="sm:w-auto sm:shrink-0">
        <SelectMenu<StorageSortMode>
          ariaLabel="Sort installed titles"
          value={sortMode}
          options={SORT_OPTIONS}
          onChange={onSortChange}
          fullWidth
        />
      </div>
    </div>
  );
}

const COLORS = [
  'bg-storage-1',
  'bg-storage-2',
  'bg-storage-3',
  'bg-storage-4',
  'bg-storage-5',
  'bg-storage-6',
  'bg-storage-7',
  'bg-storage-8',
];

// The space of a title counts once, in the first collection it is in
function groupItemsByCollection(items: MediaItem[], collections: Collection[]) {
  const all = collections.map(({ id, name }, index) => ({
    id,
    name,
    color: COLORS[index % COLORS.length],
    items: [] as MediaItem[],
  }));
  const rest = { ...NO_COLLECTION, items: [] as MediaItem[] };
  for (const item of items) {
    const home = findCollection(item, collections)?.id;
    (all.find((group) => group.id === home) ?? rest).items.push(item);
  }
  return rest.items.some((item) => totalItemBytes(item) > 0) ? [...all, rest] : all;
}

function StorageEmptyState({
  hasAnyInstalled,
  hasActiveFilter,
  onReset,
}: {
  hasAnyInstalled: boolean;
  hasActiveFilter: boolean;
  onReset: () => void;
}) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-white/[0.06] bg-white/[0.02] px-4 py-8 text-center">
      <p className="text-sm font-medium text-zinc-200">
        {hasAnyInstalled ? 'No titles match these filters' : 'Nothing is installed yet'}
      </p>
      {hasActiveFilter && (
        <button type="button" onClick={onReset} className={SMALL_BUTTON_CLASS}>
          Reset Filters
        </button>
      )}
    </div>
  );
}

interface StorageSectionProps {
  isAdmin: boolean;
  freeSpaceGB: number;
  totalSpaceGB: number;
  /** The size of the disk comes later than the titles. */
  isSpaceLoading?: boolean;
  items: MediaItem[];
  onOpenReleases: (item: MediaItem) => void;
  onDeleteTitle: (item: MediaItem) => void;
  onOpenItem: (item: MediaItem) => void;
}

/** What is installed and the space it takes. */
export function StorageSection({
  isAdmin,
  freeSpaceGB,
  totalSpaceGB,
  isSpaceLoading = false,
  items,
  onOpenReleases,
  onDeleteTitle,
  onOpenItem,
}: StorageSectionProps) {
  const features = useFeatures();
  const { collections } = features;
  const [filterId, setFilterId] = useKeptState('storage-collection', 'all');
  const chosen = collections.find((c) => c.id === filterId);
  const [searchQuery, setSearchQuery] = useKeptState('storage-search', '');
  const [sortMode, setSortMode] = useKeptState<StorageSortMode>('storage-sort', 'largest');
  const [showAll, setShowAll] = useKeptState('storage-all', false);

  const readyItems = useMemo(() => items.filter((i) => i.libraryStatus === 'ready'), [items]);
  const groups = useMemo(() => groupItemsByCollection(items, collections), [items, collections]);
  const colorOf = (item: MediaItem) =>
    groups.find((group) => group.items.includes(item))?.color ?? NO_COLLECTION.color;
  const breakdown = useMemo(
    () => computeCategoryStorageBreakdown(groups, totalSpaceGB, freeSpaceGB),
    [groups, totalSpaceGB, freeSpaceGB]
  );
  const storageStyles = STORAGE_TONE_STYLES[breakdown.pressureTone];

  const chosenItems = useMemo(
    () => (chosen ? readyItems.filter((item) => isInCollection(item, chosen)) : readyItems),
    [readyItems, chosen]
  );
  const collectionOptions = useMemo(
    () => [
      { value: 'all', label: `All (${readyItems.length})` },
      ...collections.map((c) => ({
        value: c.id,
        label: `${c.name} (${readyItems.filter((item) => isInCollection(item, c)).length})`,
      })),
    ],
    [readyItems, collections]
  );

  const filteredItems = useMemo(
    () => filterAndSortStorageItems(chosenItems, { query: searchQuery, sort: sortMode }),
    [chosenItems, searchQuery, sortMode]
  );

  const visibleItems = showAll ? filteredItems : filteredItems.slice(0, DEFAULT_VISIBLE_ITEMS);
  const canToggleShowAll = filteredItems.length > DEFAULT_VISIBLE_ITEMS;
  const hasDiskMetrics = totalSpaceGB > 0;
  const hasActiveFilter = Boolean(chosen) || searchQuery.trim().length > 0;
  const mediaReadout = breakdown.mediaBytes > 0 ? formatStorageBytes(breakdown.mediaBytes) : '0 GB';

  return (
    <Section
      title="Installed"
      side={
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs tabular-nums max-sm:w-full max-sm:justify-between max-sm:gap-x-2 max-sm:text-[11px]">
          <span className="text-zinc-400">
            <span className="text-zinc-200">{mediaReadout}</span> used
          </span>
          {isSpaceLoading && <span className="w-32 animate-pulse rounded bg-white/[0.06]">&nbsp;</span>}
          {hasDiskMetrics && (
            <span className={storageStyles.readout}>
              {`${formatGB(freeSpaceGB)} free of ${formatGB(totalSpaceGB)}`}
            </span>
          )}
        </div>
      }
    >
      <div className="glass-panel flex flex-col gap-5 rounded-2xl p-3.5 sm:p-5">
        {(hasDiskMetrics || isSpaceLoading) && (
          <StorageBreakdownBar
            groups={groups}
            breakdown={breakdown}
            barClass={storageStyles.bar}
            isSpaceLoading={isSpaceLoading}
          />
        )}

        <div className="flex flex-col gap-3">
          <StorageFiltersBar
            filterValue={chosen?.id ?? 'all'}
            collectionOptions={collectionOptions}
            searchQuery={searchQuery}
            sortMode={sortMode}
            onFilterChange={setFilterId}
            onSearchChange={setSearchQuery}
            onSortChange={setSortMode}
          />

          {filteredItems.length === 0 ? (
            <StorageEmptyState
              hasAnyInstalled={readyItems.length > 0}
              hasActiveFilter={hasActiveFilter}
              onReset={() => {
                setFilterId('all');
                setSearchQuery('');
              }}
            />
          ) : (
            <div className="flex flex-col gap-2">
              {visibleItems.map((item) => (
                <StorageItemRow
                  key={item.id}
                  item={item}
                  dotColor={colorOf(item)}
                  isAdmin={isAdmin}
                  canDownload={features.canDownload(item.format)}
                  canDelete={features.canDelete(item.format)}
                  onOpenItem={onOpenItem}
                  onOpenReleases={onOpenReleases}
                  onDeleteTitle={onDeleteTitle}
                />
              ))}

              {canToggleShowAll && (
                <button
                  type="button"
                  onClick={() => setShowAll((prev) => !prev)}
                  className="mt-1 inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-xl border border-white/[0.08] bg-white/[0.025] text-xs font-medium text-zinc-300 transition-colors hover:border-white/[0.16] hover:bg-white/[0.06] hover:text-white"
                >
                  {showAll ? (
                    <>
                      <ChevronUp className="h-3.5 w-3.5" />
                      Show Less
                    </>
                  ) : (
                    <>
                      <ChevronDown className="h-3.5 w-3.5" />
                      Show All {filteredItems.length}
                    </>
                  )}
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </Section>
  );
}
