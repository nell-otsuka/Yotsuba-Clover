import { useMemo, useState } from 'react';
import { Compass, Film, Search, Sparkles, Tv } from 'lucide-react';
import { PosterCard } from '../../components/ui/PosterCard';
import { CategoryTab, MediaItem } from '../../types';

interface DiscoverViewProps {
  items: MediaItem[];
  onOpenItem: (item: MediaItem) => void;
  onWatchItem: (item: MediaItem, epNumber?: number, seasonNumber?: number) => void;
  onQuickDownload: (item: MediaItem) => void;
}

type DiscoverFilter = 'all' | CategoryTab;

export function DiscoverView({
  items,
  onOpenItem,
  onWatchItem,
  onQuickDownload,
}: DiscoverViewProps) {
  const [catFilter, setCatFilter] = useState<DiscoverFilter>('all');
  const [genreFilter, setGenreFilter] = useState('All');
  const [query, setQuery] = useState('');

  const genres = useMemo(() => {
    const set = new Set<string>();
    items.forEach((i) => i.genres.forEach((g) => set.add(g)));
    return ['All', ...Array.from(set).sort()];
  }, [items]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items
      .filter((i) => (catFilter === 'all' ? true : i.category === catFilter))
      .filter((i) => (genreFilter === 'All' ? true : i.genres.includes(genreFilter)))
      .filter((i) =>
        !q
          ? true
          : i.title.toLowerCase().includes(q) ||
            i.studio.toLowerCase().includes(q) ||
            i.genres.some((g) => g.toLowerCase().includes(q))
      )
      .sort((a, b) => {
        const rank = (s: MediaItem['libraryStatus']) =>
          s === 'discover' ? 3 : s === 'saved' ? 2 : 1;
        const diff = rank(b.libraryStatus) - rank(a.libraryStatus);
        return diff !== 0 ? diff : b.rating - a.rating;
      });
  }, [items, catFilter, genreFilter, query]);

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
              ] as { id: DiscoverFilter; label: string; icon: typeof Compass }[]
            ).map((tab) => {
              const Icon = tab.icon;
              const active = catFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  onClick={() => setCatFilter(tab.id)}
                  className={`inline-flex h-9 items-center gap-2 rounded-xl px-3.5 text-xs font-medium transition-all ${
                    active
                      ? 'bg-accent text-accent-fg font-semibold shadow-sm'
                      : 'border border-white/[0.08] bg-white/[0.035] text-zinc-300 hover:border-white/20 hover:bg-white/[0.08] hover:text-white'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {tab.label}
                </button>
              );
            })}
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter titles, studio, genre..."
              className="h-9 w-full rounded-xl border border-white/10 bg-white/[0.04] pl-9 pr-3 text-xs text-zinc-100 placeholder:text-zinc-500 outline-none focus:border-white/25"
            />
          </div>
        </div>

        <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-1">
          {genres.map((g) => (
            <button
              key={g}
              onClick={() => setGenreFilter(g)}
              className={`shrink-0 rounded-lg px-3 py-1 text-[11px] font-medium transition-all ${
                genreFilter === g
                  ? 'bg-white/20 text-white'
                  : 'border border-white/[0.07] bg-white/[0.025] text-zinc-400 hover:text-zinc-200'
              }`}
            >
              {g}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
        {filtered.map((item) => (
          <PosterCard
            key={item.id}
            item={item}
            onOpen={onOpenItem}
            onQuickPlay={(it) => onWatchItem(it, it.resumeEpisode, it.resumeSeason)}
            onQuickDownload={onQuickDownload}
          />
        ))}
      </div>
    </div>
  );
}
