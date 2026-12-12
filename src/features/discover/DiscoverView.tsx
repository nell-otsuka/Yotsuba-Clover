import { useEffect, useMemo, useState } from 'react';
import { Compass, Film, Loader2, Search, Sparkles, Tv } from 'lucide-react';
import { discoverApi } from '../../api/arrApi';
import { PosterCard } from '../../components/ui/PosterCard';
import { Download, MediaItem } from '../../types';
import { attachDownloads } from '../../utils/downloads';
import { DiscoverQuery, DiscoverTab } from '../../utils/routes';

interface DiscoverViewProps {
  query: DiscoverQuery;
  onQueryChange: (next: DiscoverQuery) => void;
  isAdmin: boolean;
  items: MediaItem[];
  downloads: Download[];
  onOpenItem: (item: MediaItem) => void;
  onWatchItem: (item: MediaItem, epNumber?: number, seasonNumber?: number) => void;
  onQuickDownload: (item: MediaItem) => void;
}

export function DiscoverView({
  query,
  onQueryChange,
  isAdmin,
  items,
  downloads,
  onOpenItem,
  onWatchItem,
  onQuickDownload,
}: DiscoverViewProps) {
  const { tab: catFilter, genre: genreFilter, q: searchQuery } = query;
  const [remoteItems, setRemoteItems] = useState<MediaItem[]>([]);
  const [loading, setLoading] = useState(false);

  // Live Seerr / TMDB Discover & Search with 320ms debounce
  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(() => {
      setLoading(true);
      discoverApi
        .browse(catFilter, searchQuery, query.page)
        .then((res) => {
          if (!cancelled) setRemoteItems(res.items);
        })
        .catch(() => {
          if (!cancelled) setRemoteItems([]);
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    }, searchQuery.trim() ? 320 : 0);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [catFilter, searchQuery, query.page]);

  // Overlay live library status (Installed / Not Installed / Downloading) onto Discover results
  const merged = useMemo(() => {
    const libraryByKey = new Map<string, MediaItem>();
    for (const lib of items) {
      if (lib.tmdbId > 0) {
        libraryByKey.set(`${lib.category}:${lib.tmdbId}`, lib);
        libraryByKey.set(`tmdb:${lib.tmdbId}`, lib);
      }
    }
    const found = remoteItems.map((disc) => {
      const existing =
        libraryByKey.get(`${disc.category}:${disc.tmdbId}`) ||
        libraryByKey.get(`tmdb:${disc.tmdbId}`);
      return existing || disc;
    });
    return attachDownloads(found, downloads);
  }, [remoteItems, items, downloads]);

  const genres = useMemo(() => {
    const set = new Set<string>();
    merged.forEach((i) => i.genres.forEach((g) => set.add(g)));
    return ['All', ...Array.from(set).sort()];
  }, [merged]);

  const filtered = useMemo(() => {
    return merged.filter((i) => (genreFilter === 'All' ? true : i.genres.includes(genreFilter)));
  }, [merged, genreFilter]);

  return (
    <div className="flex flex-col gap-5 pb-14">
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                { id: 'all', label: 'Trending', icon: Compass },
                { id: 'anime', label: 'Anime', icon: Sparkles },
                { id: 'movies', label: 'Movies', icon: Film },
                { id: 'tv', label: 'TV Shows', icon: Tv },
              ] as { id: DiscoverTab; label: string; icon: typeof Compass }[]
            ).map((tab) => {
              const Icon = tab.icon;
              const active = catFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  onClick={() =>
                    onQueryChange({ ...query, tab: tab.id, genre: 'All', page: 1 })
                  }
                  className={`inline-flex h-9 items-center gap-2 rounded-xl border px-3.5 text-xs font-semibold transition-colors ${
                    active
                      ? 'bg-accent text-accent-fg border-transparent shadow-sm'
                      : 'border-white/[0.08] bg-white/[0.035] text-zinc-300 hover:border-white/20 hover:bg-white/[0.08] hover:text-white'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {tab.label}
                </button>
              );
            })}
          </div>

          <div className="relative w-full sm:w-72">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
            <input
              type="text"
              autoComplete="off"
              value={searchQuery}
              onChange={(e) => onQueryChange({ ...query, q: e.target.value, page: 1 })}
              placeholder="Search TMDB / Seerr..."
              className="h-9 w-full rounded-xl border border-white/10 bg-white/[0.04] pl-9 pr-3 text-xs text-zinc-100 placeholder:text-zinc-500 outline-none focus:border-white/25"
            />
          </div>
        </div>

        <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-1">
          {genres.map((g) => (
            <button
              key={g}
              onClick={() => onQueryChange({ ...query, genre: g, page: 1 })}
              className={`shrink-0 rounded-lg border px-3 py-1 text-[11px] font-medium transition-colors ${
                genreFilter === g
                  ? 'border-transparent bg-white/20 text-white'
                  : 'border-white/[0.07] bg-white/[0.025] text-zinc-400 hover:text-zinc-200'
              }`}
            >
              {g}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-20 text-zinc-400">
          <Loader2 className="h-6 w-6 animate-spin" />
        </div>
      ) : filtered.length > 0 ? (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
          {filtered.map((item) => (
            <PosterCard
              key={item.id}
              item={item}
              onOpen={onOpenItem}
              onQuickPlay={(it) => onWatchItem(it, it.resumeEpisode, it.resumeSeason)}
              onQuickDownload={isAdmin ? onQuickDownload : undefined}
            />
          ))}
        </div>
      ) : (
        <div className="glass-panel rounded-2xl px-6 py-12 text-center text-sm text-zinc-400">
          No Discover results matched. Make sure Seerr is running on port 5055.
        </div>
      )}
    </div>
  );
}
