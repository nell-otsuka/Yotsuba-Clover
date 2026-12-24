import { Download } from 'lucide-react';
import { MediaImage } from '../../components/ui/MediaImage';
import { MediaItem } from '../../types';
import { formatSeason } from '../../utils/format';

interface NewSeasonsProps {
  items: (MediaItem & { newSeason: number })[];
  onOpenItem: (item: MediaItem) => void;
  onOpenReleases: (item: MediaItem, season: number) => void;
}

/** Seasons that just started. Nothing is downloaded until someone picks a release. */
export function NewSeasons({ items, onOpenItem, onOpenReleases }: NewSeasonsProps) {
  return (
    <ul className="grid grid-cols-1 gap-3 md:grid-cols-2">
      {items.map((item) => (
        <li
          key={item.id}
          className="glass-panel flex items-center gap-3 rounded-2xl p-3 last:odd:col-span-full"
        >
          <button
            onClick={() => onOpenItem(item)}
            className="flex min-w-0 flex-1 items-center gap-3 rounded-lg text-left"
          >
            <MediaImage
              src={item.poster}
              className="h-16 w-11 shrink-0 rounded-lg border border-white/10"
            />
            <span className="min-w-0">
              <span className="block truncate text-sm font-medium text-white">{item.title}</span>
              <span className="mt-0.5 block truncate text-xs text-zinc-400">
                {formatSeason(item.newSeason)} Is Out
              </span>
            </span>
          </button>
          <button
            onClick={() => onOpenReleases(item, item.newSeason)}
            className="glass-pill inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl px-3 text-xs font-medium text-zinc-200 transition-colors max-sm:h-11"
          >
            <Download className="h-3.5 w-3.5 text-zinc-400" />
            Pick Release
          </button>
        </li>
      ))}
    </ul>
  );
}
