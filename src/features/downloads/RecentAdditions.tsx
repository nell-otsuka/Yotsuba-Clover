import { useEffect, useState } from 'react';
import { Play } from 'lucide-react';
import { MediaImage } from '../../components/ui/MediaImage';
import { MediaItem } from '../../types';
import { formatAgo, formatEpisodes, RecentAddition } from '../../utils/downloads';

const REFRESH_NOW_MS = 30_000;

interface RecentAdditionsProps {
  additions: RecentAddition[];
  onOpenItem: (item: MediaItem) => void;
  onWatchItem: (item: MediaItem, epNumber?: number, seasonNumber?: number) => void;
}

export function RecentAdditions({ additions, onOpenItem, onWatchItem }: RecentAdditionsProps) {
  const [now, setNow] = useState(Date.now);

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), REFRESH_NOW_MS);
    return () => window.clearInterval(id);
  }, []);

  return (
    <ul className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
      {additions.map(({ item, title, season, episodes, addedAt }) => (
        <li
          key={`${title}-${season}-${addedAt}`}
          className="glass-panel flex items-center gap-3 rounded-2xl p-3"
        >
          <button
            onClick={() => item && onOpenItem(item)}
            disabled={!item}
            className="flex min-w-0 flex-1 items-center gap-3 rounded-lg text-left"
          >
            <MediaImage
              src={item?.poster}
              className="h-16 w-11 shrink-0 rounded-lg border border-white/10"
            />
            <span className="min-w-0">
              <span className="block truncate text-sm font-medium text-white">{title}</span>
              {season !== null && (
                <span className="mt-0.5 block truncate text-xs text-zinc-400">
                  Season {season} · {formatEpisodes(episodes)}
                </span>
              )}
              <span className="mt-0.5 block text-[11px] text-zinc-500">
                {formatAgo(addedAt, now)}
              </span>
            </span>
          </button>
          {item ? (
            <button
              onClick={() => onWatchItem(item, episodes[0], season ?? undefined)}
              aria-label={`Watch ${title}`}
              className="bg-accent text-accent-fg flex h-9 w-9 shrink-0 items-center justify-center rounded-full"
            >
              <Play className="ml-0.5 h-3.5 w-3.5 fill-current" />
            </button>
          ) : (
            <span className="shrink-0 text-[11px] text-zinc-400">Almost ready</span>
          )}
        </li>
      ))}
    </ul>
  );
}
