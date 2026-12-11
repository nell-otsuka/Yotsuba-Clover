import { useState } from 'react';
import { Play } from 'lucide-react';
import { MediaItem } from '../../types';
import { formatAgo, formatEpisodes, RecentAddition } from '../../utils/downloads';

interface RecentAdditionsProps {
  additions: RecentAddition[];
  onOpenItem: (item: MediaItem) => void;
  onWatchItem: (item: MediaItem, epNumber?: number, seasonNumber?: number) => void;
}

export function RecentAdditions({ additions, onOpenItem, onWatchItem }: RecentAdditionsProps) {
  const [now] = useState(Date.now);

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
            <span className="h-16 w-11 shrink-0 overflow-hidden rounded-lg border border-white/10 bg-zinc-900">
              {item?.poster && (
                <img src={item.poster} alt="" className="h-full w-full object-cover" />
              )}
            </span>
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
