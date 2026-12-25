import { useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, Download, Search, Trash2, X } from 'lucide-react';
import { MediaImage } from '../../components/ui/MediaImage';
import { SelectMenu } from '../../components/ui/SelectMenu';
import { useFeatures } from '../../hooks/useFeatures';
import { CategoryTab, MediaItem } from '../../types';
import { formatReadableType, isMovieFormat } from '../../utils/format';
import {
  STORAGE_CATEGORIES,
  StorageCategoryFilter,
  StoragePressureTone,
  StorageSortMode,
  computeCategoryStorageBreakdown,
  filterAndSortStorageItems,
  formatLastWatched,
  formatStorageBytes,
  totalItemBytes,
} from '../../utils/storage';
import { Section } from './Section';

const DEFAULT_VISIBLE_ITEMS = 6;

const STORAGE_TONE_STYLES: Record<StoragePressureTone, { bar: string; readout: string }> = {
  neutral: { bar: 'bg-white/30', readout: 'text-zinc-300' },
  warning: { bar: 'bg-amber-400/80', readout: 'text-amber-300' },
  critical: { bar: 'bg-red-400/85', readout: 'text-red-300' },
};

const CATEGORY_META: Record<CategoryTab, { label: string; bar: string; dot: string }> = {
  anime: { label: 'Anime', bar: 'bg-violet-400', dot: 'bg-violet-400' },
  movies: { label: 'Movies', bar: 'bg-sky-400', dot: 'bg-sky-400' },
  tv: { label: 'TV', bar: 'bg-emerald-400', dot: 'bg-emerald-400' },
};

const CATEGORY_PILLS: { id: StorageCategoryFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'anime', label: 'Anime' },
  { id: 'movies', label: 'Movies' },
  { id: 'tv', label: 'TV' },
];

const SORT_OPTIONS: { value: StorageSortMode; label: string }[] = [
  { value: 'largest', label: 'Largest' },
  { value: 'smallest', label: 'Smallest' },
  { value: 'least-recently-watched', label: 'Least recently watched' },
];

function formatPct(value: number, hasBytes: boolean): string {
  if (!hasBytes) return '0%';
  return value < 1 ? '<1%' : `${value}%`;
}

function formatInstalledMeta(item: MediaItem): string {
  const base = formatReadableType(item.format);
  if (isMovieFormat(item.format)) return base;

  const count = item.installedEpisodes ?? 0;
  if (count <= 0) return base;
  return `${base} · ${count === 1 ? '1 Episode' : `${count} Episodes`}`;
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
  const [categoryFilter, setCategoryFilter] = useState<StorageCategoryFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortMode, setSortMode] = useState<StorageSortMode>('largest');
  const [showAll, setShowAll] = useState(false);

  const readyItems = useMemo(() => items.filter((i) => i.libraryStatus === 'ready'), [items]);
  const breakdown = useMemo(
    () => computeCategoryStorageBreakdown(items, totalSpaceGB, freeSpaceGB),
    [items, totalSpaceGB, freeSpaceGB]
  );
  const storageStyles = STORAGE_TONE_STYLES[breakdown.pressureTone];

  const categoryCounts = useMemo(() => {
    const counts: Record<StorageCategoryFilter, number> = {
      all: readyItems.length,
      anime: 0,
      movies: 0,
      tv: 0,
    };
    for (const item of readyItems) {
      if (item.category === 'anime' || item.category === 'movies' || item.category === 'tv') {
        counts[item.category] += 1;
      }
    }
    return counts;
  }, [readyItems]);

  const filteredItems = useMemo(
    () =>
      filterAndSortStorageItems(readyItems, {
        category: categoryFilter,
        query: searchQuery,
        sort: sortMode,
      }),
    [readyItems, categoryFilter, searchQuery, sortMode]
  );

  const visibleItems = showAll ? filteredItems : filteredItems.slice(0, DEFAULT_VISIBLE_ITEMS);
  const canToggleShowAll = filteredItems.length > DEFAULT_VISIBLE_ITEMS;
  const hasDiskMetrics = totalSpaceGB > 0;
  const hasActiveFilter = categoryFilter !== 'all' || searchQuery.trim().length > 0;
  const mediaReadout =
    breakdown.mediaBytes > 0 ? formatStorageBytes(breakdown.mediaBytes) : '0.0 GB';

  return (
    <Section
      title="Storage"
      side={
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs tabular-nums max-sm:w-full max-sm:justify-between max-sm:gap-x-2 max-sm:text-[11px]">
          <span className="text-zinc-400">
            <span className="text-zinc-200">{readyItems.length}</span>{' '}
            {readyItems.length === 1 ? 'title' : 'titles'}
          </span>
          <span className="text-zinc-400">
            <span className="text-zinc-200">{mediaReadout}</span> media
          </span>
          <span className={storageStyles.readout}>
            {hasDiskMetrics
              ? `${freeSpaceGB.toFixed(1)} GB free / ${totalSpaceGB} GB`
              : 'Disk space unavailable'}
          </span>
        </div>
      }
    >
      <div className="glass-panel flex flex-col gap-5 rounded-2xl p-3.5 sm:p-5">
        {hasDiskMetrics && (
          <div>
            <div className="flex h-3 w-full gap-px overflow-hidden rounded-full bg-white/[0.06]">
              {STORAGE_CATEGORIES.map((cat) => {
                const slice = breakdown.categories[cat];
                if (slice.widthPct <= 0) return null;
                const meta = CATEGORY_META[cat];
                const tooltip = `${meta.label}: ${slice.gb.toFixed(1)} GB (${formatPct(slice.mediaPct, slice.bytes > 0)} of media, ${formatPct(slice.pct, slice.bytes > 0)} of disk)`;
                return (
                  <div
                    key={cat}
                    title={tooltip}
                    className={`h-full ${meta.bar} transition-colors`}
                    style={{ width: `${slice.widthPct}%` }}
                  />
                );
              })}
              {breakdown.otherWidthPct > 0 && (
                <div
                  title={`Other files: ${breakdown.otherGB.toFixed(1)} GB (${formatPct(breakdown.otherPct, breakdown.otherGB > 0)} of disk)`}
                  className={`h-full ${storageStyles.bar} transition-colors`}
                  style={{ width: `${breakdown.otherWidthPct}%` }}
                />
              )}
              {breakdown.freeGB > 0 && (
                <div
                  title={`Free space: ${breakdown.freeGB.toFixed(1)} GB (${formatPct(breakdown.freePct, breakdown.freeGB > 0)} of disk)`}
                  className="h-full flex-1 bg-transparent"
                />
              )}
            </div>

            <div className="mt-2.5 grid grid-cols-2 gap-x-4 gap-y-1.5 text-[11px] sm:flex sm:flex-wrap sm:items-center text-zinc-400">
              {STORAGE_CATEGORIES.map((cat) => {
                const slice = breakdown.categories[cat];
                const meta = CATEGORY_META[cat];
                return (
                  <span key={cat} className="inline-flex items-center gap-1.5 tabular-nums">
                    <span className={`h-2 w-2 rounded-full ${meta.dot}`} />
                    <span>
                      {meta.label}: {slice.gb.toFixed(1)} GB
                      {slice.bytes > 0 ? ` (${formatPct(slice.mediaPct, true)})` : ''}
                    </span>
                  </span>
                );
              })}
              <span className="inline-flex items-center gap-1.5 tabular-nums">
                <span className={`h-2 w-2 rounded-full ${storageStyles.bar}`} />
                <span>Other files: {breakdown.otherGB.toFixed(1)} GB</span>
              </span>
            </div>
          </div>
        )}

        <div className="flex flex-col gap-3">
          <div className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
            <div className="grid w-full grid-cols-4 rounded-xl border border-white/[0.08] bg-white/[0.025] p-1 sm:flex sm:w-auto sm:flex-wrap sm:items-center">
              {CATEGORY_PILLS.map((pill) => {
                const active = categoryFilter === pill.id;
                return (
                  <button
                    key={pill.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setCategoryFilter(pill.id)}
                    className={`flex items-center justify-center gap-1 whitespace-nowrap rounded-lg px-1.5 py-1.5 text-xs font-semibold transition-colors sm:gap-1.5 sm:px-3 ${
                      active ? 'bg-accent text-accent-fg' : 'text-zinc-400 hover:text-zinc-100'
                    }`}
                  >
                    <span>{pill.label}</span>
                    <span
                      className={`text-[10px] tabular-nums ${
                        active ? 'text-black/60' : 'text-zinc-600'
                      }`}
                    >
                      {categoryCounts[pill.id]}
                    </span>
                  </button>
                );
              })}
            </div>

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
                    setCategoryFilter('all');
                    setSearchQuery('');
                  }}
                  className="glass-pill rounded-xl px-3.5 py-1.5 text-xs font-medium text-zinc-200"
                >
                  Reset Filters
                </button>
              )}
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              {visibleItems.map((item) => {
                const bytes = totalItemBytes(item);
                const catMeta = CATEGORY_META[item.category] ?? CATEGORY_META.tv;
                const lastWatched = formatLastWatched(item.lastPlayedAt);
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
                        <div className="mt-0.5 flex items-center gap-x-1 overflow-hidden whitespace-nowrap text-[11px] sm:gap-x-1.5 text-zinc-400">
                          <span
                            className={`inline-block h-1.5 w-1.5 shrink-0 rounded-full ${catMeta.dot}`}
                          />
                          <span className="truncate">{formatInstalledMeta(item)}</span>
                          <span className="text-zinc-600">·</span>
                          <span className="text-zinc-500">{lastWatched}</span>
                        </div>
                      </div>
                    </div>

                    <div className="flex w-full items-center justify-between gap-2 border-t border-white/[0.06] pt-2 sm:w-auto sm:shrink-0 sm:justify-end sm:gap-2.5 sm:border-t-0 sm:pt-0">
                      <span className="font-mono text-xs text-zinc-200 tabular-nums sm:min-w-[60px] sm:text-right">
                        {bytes > 0 ? formatStorageBytes(bytes) : 'Unknown'}
                      </span>

                      {isAdmin && (
                        <div className="flex items-center gap-2">
                          {features.canDownload(item.format) && (
                            <button
                              type="button"
                              onClick={() => onOpenReleases(item)}
                              className="inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border border-white/10 bg-white/[0.04] px-2.5 text-[11px] font-medium text-zinc-200 transition-colors hover:border-white/25 hover:bg-white/[0.09] hover:text-white"
                            >
                              <Download className="h-3 w-3 text-zinc-400" />
                              Pick Release
                            </button>
                          )}
                          {features.canDelete(item.format) && (
                            <button
                              type="button"
                              onClick={() => onDeleteTitle(item)}
                              className="inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border border-white/10 bg-white/[0.04] px-2.5 text-[11px] font-medium text-zinc-300 transition-colors hover:border-red-400/35 hover:bg-red-500/15 hover:text-red-200"
                            >
                              <Trash2 className="h-3 w-3" />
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
