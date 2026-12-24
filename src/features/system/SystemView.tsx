import { useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  CircleHelp,
  Download,
  ExternalLink,
  FolderSync,
  HardDrive,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { MediaImage } from '../../components/ui/MediaImage';
import { SelectMenu } from '../../components/ui/SelectMenu';
import { CategoryTab, MediaItem, ServiceHealth } from '../../types';
import { formatReadableType, isMovieFormat } from '../../utils/format';
import { groupEpisodesBySeason } from '../../utils/seasons';
import { HealthTone, summarizeServices } from '../../utils/serviceHealth';
import { resolveServiceHref } from '../../utils/serviceLink';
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

const DEFAULT_VISIBLE_ITEMS = 6;

const HEALTH_BADGE_STYLES: Record<HealthTone, string> = {
  checking: 'border-white/10 bg-white/[0.04] text-zinc-300',
  healthy: 'border-emerald-400/25 bg-emerald-500/10 text-emerald-300',
  warning: 'border-amber-400/25 bg-amber-500/10 text-amber-300',
};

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

  const groups = groupEpisodesBySeason(item.episodes);
  const installedSeasons = groups.filter((g) => g.downloadedCount > 0).length;
  const seasonCount = installedSeasons || item.seasonsCount || 0;
  if (seasonCount <= 0) return base;
  return `${base} · ${seasonCount} ${seasonCount === 1 ? 'season' : 'seasons'}`;
}

interface SystemViewProps {
  isAdmin: boolean;
  canSwitchVpn: boolean;
  services: ServiceHealth[];
  seasonsMatch: boolean;
  freeSpaceGB: number;
  totalSpaceGB: number;
  readyItems: MediaItem[];
  libraryItems?: MediaItem[];
  onSwitchVpn: () => void;
  onScanJellyfin: () => void;
  onSyncProwlarr: () => void;
  onMatchSeasons: () => void;
  onOpenReleases: (item: MediaItem) => void;
  onDeleteTitle: (item: MediaItem) => void;
  onOpenItem: (item: MediaItem) => void;
}

export function SystemView({
  isAdmin,
  canSwitchVpn,
  services,
  seasonsMatch,
  freeSpaceGB,
  totalSpaceGB,
  readyItems,
  libraryItems,
  onSwitchVpn,
  onScanJellyfin,
  onSyncProwlarr,
  onMatchSeasons,
  onOpenReleases,
  onDeleteTitle,
  onOpenItem,
}: SystemViewProps) {
  const [categoryFilter, setCategoryFilter] = useState<StorageCategoryFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortMode, setSortMode] = useState<StorageSortMode>('largest');
  const [showAll, setShowAll] = useState(false);

  const health = summarizeServices(services);
  const HealthIcon = health.tone === 'warning' ? AlertTriangle : Activity;
  const allTracked = libraryItems ?? readyItems;
  const breakdown = useMemo(
    () => computeCategoryStorageBreakdown(allTracked, totalSpaceGB, freeSpaceGB),
    [allTracked, totalSpaceGB, freeSpaceGB]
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
    <div className="flex flex-col gap-5 pb-14">
      <section
        className={`grid gap-2 sm:flex sm:flex-wrap sm:items-center ${isAdmin ? 'grid-cols-2' : ''}`}
      >
        <div
          className={`inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-semibold max-sm:h-11 max-sm:justify-center max-sm:rounded-xl sm:mr-auto ${
            isAdmin && !canSwitchVpn ? 'max-sm:col-span-2' : ''
          } ${HEALTH_BADGE_STYLES[health.tone]}`}
        >
          <HealthIcon className="h-3.5 w-3.5 max-sm:h-4 max-sm:w-4" />
          {health.label}
        </div>

        {isAdmin && (
          <>
            {canSwitchVpn && (
              <button
                onClick={onSwitchVpn}
                className="bg-accent text-accent-fg inline-flex h-9 items-center justify-center gap-2 whitespace-nowrap rounded-xl px-4 text-xs font-semibold transition-colors max-sm:h-11 sm:shrink-0"
              >
                <ShieldCheck className="h-4 w-4 shrink-0" />
                Switch VPN Node
              </button>
            )}
            <button
              onClick={onScanJellyfin}
              className="glass-pill inline-flex h-9 items-center justify-center gap-2 whitespace-nowrap rounded-xl px-4 text-xs font-medium text-zinc-200 transition-colors max-sm:h-11 sm:shrink-0"
            >
              <FolderSync className="h-4 w-4 shrink-0 text-zinc-400" />
              <span className="truncate">Jellyfin Scan</span>
            </button>
            <button
              onClick={onSyncProwlarr}
              className="glass-pill inline-flex h-9 items-center justify-center gap-2 whitespace-nowrap rounded-xl px-4 text-xs font-medium text-zinc-200 transition-colors max-sm:h-11 sm:shrink-0"
            >
              <RefreshCw className="h-4 w-4 shrink-0 text-zinc-400" />
              <span className="truncate">Sync Indexers</span>
            </button>
          </>
        )}
      </section>

      {!seasonsMatch && (
        <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-400/20 bg-amber-500/[0.07] px-5 py-4">
          <div className="min-w-0 flex-1">
            <h2 className="font-display text-sm font-bold text-white">
              Seasons Do Not Match Sonarr
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-zinc-300">
              Seerr counts the seasons of some shows differently, so the wrong season could be
              downloaded.
            </p>
          </div>
          {isAdmin && (
            <button
              onClick={onMatchSeasons}
              className="bg-accent text-accent-fg h-9 shrink-0 rounded-xl px-4 text-xs font-semibold transition-colors"
            >
              Use Sonarr Seasons
            </button>
          )}
        </section>
      )}

      <section className="grid grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-4">
        {services.map((svc) => {
          const hostname = typeof window !== 'undefined' ? window.location.hostname : '';
          const href = isAdmin ? resolveServiceHref(svc.url, hostname) : null;
          return (
            <div key={svc.id} className="glass-panel flex flex-col gap-2 rounded-2xl px-3.5 py-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  {href ? (
                    <a
                      href={href}
                      target="_blank"
                      rel="noreferrer"
                      className="group flex h-5 items-center gap-1.5 font-display text-sm font-bold text-white transition-colors hover:text-accent"
                    >
                      <span className="truncate">{svc.name}</span>
                      <ExternalLink className="h-3 w-3 shrink-0 text-zinc-500 transition-colors group-hover:text-accent" />
                    </a>
                  ) : (
                    <h3 className="h-5 truncate font-display text-sm font-bold leading-5 text-white">
                      {svc.name}
                    </h3>
                  )}
                  <p className="truncate text-[11px] text-zinc-500">{svc.role}</p>
                </div>
                {svc.status === 'healthy' ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                ) : svc.status === 'unknown' ? (
                  <CircleHelp className="h-4 w-4 shrink-0 text-zinc-500" />
                ) : (
                  <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" />
                )}
              </div>

              <p
                className="line-clamp-2 min-h-8 text-[11px] leading-4 text-zinc-400"
                title={svc.detail}
              >
                {svc.detail}
              </p>

              <div className="mt-auto flex items-center justify-between gap-2 border-t border-white/[0.06] pt-2 text-[11px]">
                <span className="truncate text-zinc-500">{svc.metricLabel || 'Status'}</span>
                <span className="shrink-0 rounded-md border border-white/10 bg-white/[0.05] px-2 py-0.5 font-mono text-[10px] font-medium text-zinc-200 tabular-nums">
                  {svc.metric}
                </span>
              </div>
            </div>
          );
        })}
      </section>

      <section className="glass-panel flex flex-col gap-5 rounded-2xl p-3.5 sm:p-5">
        <div>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <HardDrive className="h-4 w-4 text-zinc-300" />
              <h2 className="font-display text-sm font-bold text-white">Host Media Storage</h2>
            </div>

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
          </div>

          {hasDiskMetrics && (
            <>
              <div className="mt-3 flex h-3 w-full gap-px overflow-hidden rounded-full bg-white/[0.06]">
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

              <div className="mt-2.5 grid grid-cols-2 gap-x-4 gap-y-1.5 text-[11px] sm:grid-cols-3 xl:flex xl:items-center text-zinc-400">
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
                <span className="inline-flex items-center gap-1.5 tabular-nums">
                  <span className="h-2 w-2 rounded-full bg-white/15 ring-1 ring-white/10" />
                  <span>Free: {breakdown.freeGB.toFixed(1)} GB</span>
                </span>
                <span className="text-zinc-500 tabular-nums xl:ml-auto">
                  {breakdown.usedPct}% used
                </span>
              </div>
            </>
          )}
        </div>

        <div className="flex flex-col gap-3 border-t border-white/[0.07] pt-4">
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
                    className={`flex items-center justify-center gap-1 whitespace-nowrap rounded-lg border px-1.5 py-1 text-xs font-semibold transition-colors sm:gap-1.5 sm:px-2.5 ${
                      active
                        ? 'bg-accent text-accent-fg border-transparent'
                        : 'border-transparent text-zinc-400 hover:text-zinc-100'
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
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search titles..."
                  aria-label="Search installed titles"
                  autoComplete="off"
                  data-lpignore="true"
                  data-1p-ignore="true"
                  className="h-8 w-full rounded-xl border border-white/10 bg-[#0e0e13] pl-8 pr-7 pointer-coarse:h-10 text-xs text-zinc-100 outline-none transition-colors placeholder:text-zinc-500 focus:border-white/25"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label="Clear search"
                    className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-zinc-500 transition-colors hover:text-zinc-200"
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
              <p className="text-xs text-zinc-400">
                {readyItems.length === 0
                  ? 'No installed titles found.'
                  : 'No installed titles match your filter.'}
              </p>
              {hasActiveFilter && (
                <button
                  type="button"
                  onClick={() => {
                    setCategoryFilter('all');
                    setSearchQuery('');
                  }}
                  className="inline-flex h-7 items-center rounded-lg border border-white/10 bg-white/[0.04] px-3 text-[11px] font-medium text-zinc-200 transition-colors hover:border-white/20 hover:bg-white/[0.08]"
                >
                  Clear filter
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
                        <div className="mt-0.5 flex items-center gap-x-1 whitespace-nowrap text-[11px] sm:gap-x-1.5 text-zinc-400">
                          <span
                            className={`inline-block h-1.5 w-1.5 shrink-0 rounded-full ${catMeta.dot}`}
                          />
                          <span>{formatInstalledMeta(item)}</span>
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
                          <button
                            type="button"
                            onClick={() => onOpenReleases(item)}
                            className="inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border border-white/10 bg-white/[0.04] px-2.5 text-[11px] font-medium text-zinc-200 transition-colors hover:border-white/25 hover:bg-white/[0.09] hover:text-white"
                          >
                            <Download className="h-3 w-3 text-zinc-400" />
                            Pick Release
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteTitle(item)}
                            className="inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border border-white/10 bg-white/[0.04] px-2.5 text-[11px] font-medium text-zinc-300 transition-colors hover:border-red-400/35 hover:bg-red-500/15 hover:text-red-200"
                          >
                            <Trash2 className="h-3 w-3" />
                            Delete
                          </button>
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
                      Show top {DEFAULT_VISIBLE_ITEMS}
                    </>
                  ) : (
                    <>
                      <ChevronDown className="h-3.5 w-3.5" />
                      Show all ({filteredItems.length} titles)
                    </>
                  )}
                </button>
              )}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
