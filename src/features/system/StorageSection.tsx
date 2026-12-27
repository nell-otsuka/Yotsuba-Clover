import { useMemo } from 'react';
import { ChevronDown, ChevronUp, Download, Search, Trash2, X } from 'lucide-react';
import { SMALL_BUTTON_CLASS } from '../../components/ui/buttonClasses';
import { MediaImage } from '../../components/ui/MediaImage';
import { SelectMenu } from '../../components/ui/SelectMenu';
import { TabStrip } from '../../components/ui/TabStrip';
import { useFeatures } from '../../hooks/useFeatures';
import { useKeptState } from '../../hooks/useKeptState';
import { MediaItem } from '../../types';
import { findCollection, isInCollection } from '../../utils/collections';
import { formatGB } from '../../utils/downloads';
import { formatReadableType, isMovieFormat } from '../../utils/format';
import {
  StoragePressureTone,
  StorageSortMode,
  computeCategoryStorageBreakdown,
  filterAndSortStorageItems,
  formatLastWatched,
  formatStorageBytes,
  totalItemBytes,
} from '../../utils/storage';
import { Section } from '../downloads/Section';

const DEFAULT_VISIBLE_ITEMS = 6;

const STORAGE_TONE_STYLES: Record<StoragePressureTone, { bar: string; readout: string }> = {
  neutral: { bar: 'bg-white/30', readout: 'text-zinc-300' },
  warning: { bar: 'bg-amber-400/80', readout: 'text-amber-300' },
  critical: { bar: 'bg-red-400/85', readout: 'text-red-300' },
};

/** One for each collection, over again when there are more. */
const COLORS = [
  'bg-violet-400',
  'bg-sky-400',
  'bg-emerald-400',
  'bg-orange-400',
  'bg-pink-400',
  'bg-lime-400',
  'bg-indigo-400',
  'bg-teal-400',
];
/** Titles that are in no collection. */
const NO_COLLECTION = { id: '', name: 'Other titles', color: 'bg-zinc-400' };

const SORT_OPTIONS: { value: StorageSortMode; label: string }[] = [
  { value: 'largest', label: 'Largest' },
  { value: 'smallest', label: 'Smallest' },
  { value: 'least-recently-watched', label: 'Least Recently Watched' },
];

function formatPct(value: number, hasBytes: boolean): string {
  if (!hasBytes) return '0%';
  return value < 1 ? '<1%' : `${value}%`;
}

function formatInstalledCount(item: MediaItem): string {
  const count = item.installedEpisodes ?? 0;
  if (isMovieFormat(item.format) || count <= 0) return '';
  return `${count} ${count === 1 ? 'Episode' : 'Episodes'}`;
}

interface StorageSectionProps {
  isAdmin: boolean;
  freeSpaceGB: number;
  totalSpaceGB: number;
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
  // The space of a title counts once, in the first collection it is in
  const groups = useMemo(() => {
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
  }, [items, collections]);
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
  const pills = useMemo(
    () => [
      { id: 'all', name: 'All', count: readyItems.length },
      ...collections.map((c) => ({
        id: c.id,
        name: c.name,
        count: readyItems.filter((item) => isInCollection(item, c)).length,
      })),
    ],
    [readyItems, collections]
  );

  const filteredItems = useMemo(
    () =>
      filterAndSortStorageItems(chosenItems, {
        query: searchQuery,
        sort: sortMode,
      }),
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
            <span className="text-zinc-200">{readyItems.length}</span>{' '}
            {readyItems.length === 1 ? 'title' : 'titles'}
          </span>
          <span className="text-zinc-400">
            <span className="text-zinc-200">{mediaReadout}</span> media
          </span>
          {hasDiskMetrics && (
            <span className={storageStyles.readout}>
              {`${formatGB(freeSpaceGB)} free of ${formatGB(totalSpaceGB)}`}
            </span>
          )}
        </div>
      }
    >
      <div className="glass-panel flex flex-col gap-5 rounded-2xl p-3.5 sm:p-5">
        {hasDiskMetrics && (
          <div>
            <div className="flex h-3 w-full gap-px overflow-hidden rounded-full bg-white/[0.06]">
              {groups.map((meta, index) => {
                const slice = breakdown.slices[index];
                if (slice.widthPct <= 0) return null;
                const tooltip = `${meta.name}: ${formatGB(slice.gb)} (${formatPct(slice.mediaPct, slice.bytes > 0)} of media, ${formatPct(slice.pct, slice.bytes > 0)} of disk)`;
                return (
                  <div
                    key={meta.id}
                    title={tooltip}
                    className={`h-full ${meta.color} transition-colors`}
                    style={{ width: `${slice.widthPct}%` }}
                  />
                );
              })}
              {breakdown.otherWidthPct > 0 && (
                <div
                  title={`Other files: ${formatGB(breakdown.otherGB)} (${formatPct(breakdown.otherPct, breakdown.otherGB > 0)} of disk)`}
                  className={`h-full ${storageStyles.bar} transition-colors`}
                  style={{ width: `${breakdown.otherWidthPct}%` }}
                />
              )}
              {breakdown.freeGB > 0 && (
                <div
                  title={`Free space: ${formatGB(breakdown.freeGB)} (${formatPct(breakdown.freePct, breakdown.freeGB > 0)} of disk)`}
                  className="h-full flex-1 bg-transparent"
                />
              )}
            </div>

            <div className="mt-2.5 grid grid-cols-2 justify-between gap-x-3 gap-y-1.5 whitespace-nowrap text-[11px] sm:justify-start sm:gap-x-4 sm:flex sm:flex-wrap sm:items-center text-zinc-400">
              {groups.map((meta, index) => {
                const slice = breakdown.slices[index];
                if (slice.bytes <= 0) return null;
                return (
                  <span
                    key={meta.id}
                    className="inline-flex min-w-0 items-center gap-1.5 tabular-nums"
                  >
                    <span className={`h-2 w-2 shrink-0 rounded-full ${meta.color}`} />
                    <span className="truncate">{meta.name}</span>
                    <span className="shrink-0">
                      {formatGB(slice.gb)}
                      <span className="max-[380px]:hidden">{` (${formatPct(slice.mediaPct, true)})`}</span>
                    </span>
                  </span>
                );
              })}
              <span className="inline-flex items-center gap-1.5 tabular-nums">
                <span className={`h-2 w-2 rounded-full ${storageStyles.bar}`} />
                <span>Other files</span>
                <span>{formatGB(breakdown.otherGB)}</span>
              </span>
            </div>
          </div>
        )}

        <div className="flex flex-col gap-3">
          <div className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
            <TabStrip wraps>
              {pills.map((pill) => {
                const active = (chosen?.id ?? 'all') === pill.id;
                return (
                  <button
                    key={pill.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setFilterId(pill.id)}
                    className={`flex items-center justify-center gap-1 whitespace-nowrap rounded-lg px-1.5 py-1.5 text-xs font-semibold transition-colors sm:gap-1.5 sm:px-3 ${
                      active ? 'bg-accent text-accent-fg' : 'text-zinc-400 hover:text-zinc-100'
                    }`}
                  >
                    <span>{pill.name}</span>
                    <span
                      className={`text-[10px] tabular-nums ${
                        active ? 'text-black/60' : 'text-zinc-600'
                      }`}
                    >
                      {pill.count}
                    </span>
                  </button>
                );
              })}
            </TabStrip>

            <div className="grid w-full grid-cols-2 items-center gap-2 sm:flex sm:w-auto sm:min-w-[20rem] sm:flex-1 sm:justify-end">
              <div className="relative min-w-0 flex-1 lg:w-52 lg:flex-none">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search titles..."
                  aria-label="Search installed titles"
                  autoComplete="off"
                  data-lpignore="true"
                  data-1p-ignore="true"
                  className="h-8 w-full rounded-xl border border-white/10 bg-[#0e0e13] pl-9 pr-7 pointer-coarse:h-10 text-xs text-zinc-100 outline-none transition-colors placeholder:text-zinc-500 focus:border-white/25"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label="Clear search"
                    className="absolute right-2 top-1/2 flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded-md text-zinc-400 transition-colors hover:text-white"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              <SelectMenu<StorageSortMode>
                ariaLabel="Sort installed titles"
                value={sortMode}
                options={SORT_OPTIONS}
                onChange={setSortMode}
                fullWidth
              />
            </div>
          </div>

          {filteredItems.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-white/[0.06] bg-white/[0.02] px-4 py-8 text-center">
              <p className="text-sm font-medium text-zinc-200">
                {readyItems.length === 0
                  ? 'Nothing is installed yet'
                  : 'No titles match these filters'}
              </p>
              {hasActiveFilter && (
                <button
                  type="button"
                  onClick={() => {
                    setFilterId('all');
                    setSearchQuery('');
                  }}
                  className={SMALL_BUTTON_CLASS}
                >
                  Reset Filters
                </button>
              )}
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              {visibleItems.map((item) => {
                const bytes = totalItemBytes(item);
                const lastWatched = formatLastWatched(item.lastPlayedAt);
                const installedCount = formatInstalledCount(item);
                return (
                  <div
                    key={item.id}
                    className="flex flex-col gap-2.5 rounded-xl border border-white/[0.06] bg-white/[0.02] px-3 py-2.5 transition-colors hover:border-white/[0.12] hover:bg-white/[0.035] sm:flex-row sm:items-center sm:justify-between sm:gap-3"
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-3">
                      <button
                        type="button"
                        onClick={() => onOpenItem(item)}
                        aria-label={`Open ${item.title}`}
                        className="shrink-0 overflow-hidden rounded-md border border-white/10 transition-colors hover:border-white/25"
                      >
                        <MediaImage src={item.poster} className="h-12 w-8" />
                      </button>

                      <div className="min-w-0 flex-1">
                        <button
                          type="button"
                          onClick={() => onOpenItem(item)}
                          className="block max-w-full truncate text-left text-xs font-semibold text-zinc-100 transition-colors hover:text-white hover:underline"
                        >
                          {item.title}
                        </button>
                        <div className="mt-0.5 flex items-center gap-x-2.5 whitespace-nowrap text-[11px] text-zinc-400">
                          <span className="flex shrink-0 items-center gap-1.5">
                            <span className={`h-1.5 w-1.5 rounded-full ${colorOf(item)}`} />
                            {formatReadableType(item.format)}
                          </span>
                          {installedCount && <span className="shrink-0">{installedCount}</span>}
                          <span className="truncate text-zinc-500">{lastWatched}</span>
                        </div>
                      </div>
                    </div>

                    <div className="flex w-full items-center justify-between gap-2 sm:w-auto sm:shrink-0 sm:justify-end sm:gap-2.5">
                      <span className="shrink-0 whitespace-nowrap text-xs text-zinc-200 tabular-nums sm:min-w-[60px] sm:text-right">
                        {bytes > 0 ? formatStorageBytes(bytes) : 'Unknown'}
                      </span>

                      {isAdmin && (
                        <div className="flex items-center gap-2 max-[380px]:[&_svg]:hidden">
                          {features.canDownload(item.format) && (
                            <button
                              type="button"
                              onClick={() => onOpenReleases(item)}
                              className={SMALL_BUTTON_CLASS}
                            >
                              <Download className="h-3.5 w-3.5 text-zinc-400" />
                              Pick Release
                            </button>
                          )}
                          {features.canDelete(item.format) && (
                            <button
                              type="button"
                              onClick={() => onDeleteTitle(item)}
                              className={`${SMALL_BUTTON_CLASS} hover:border-red-400/35 hover:bg-red-500/15 hover:text-red-200`}
                            >
                              <Trash2 className="h-3.5 w-3.5 text-zinc-400" />
                              Delete Files
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}

              {canToggleShowAll && (
                <button
                  type="button"
                  onClick={() => setShowAll((prev) => !prev)}
                  className="mt-1 inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-xl border border-white/[0.08] bg-white/[0.025] text-xs font-medium text-zinc-300 transition-colors hover:border-white/[0.16] hover:bg-white/[0.06] hover:text-white"
                >
                  {showAll ? (
                    <>
                      <ChevronUp className="h-3.5 w-3.5" />
                      Show Top {DEFAULT_VISIBLE_ITEMS}
                    </>
                  ) : (
                    <>
                      <ChevronDown className="h-3.5 w-3.5" />
                      Show All ({filteredItems.length} titles)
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
