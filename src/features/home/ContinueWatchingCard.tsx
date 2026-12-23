import { Play } from 'lucide-react';
import { MediaImage } from '../../components/ui/MediaImage';
import { MediaItem } from '../../types';
import { formatDurationMinutes, formatEpisodeCode } from '../../utils/format';

interface ContinueWatchingCardProps {
  items: MediaItem[];
  onOpen: (item: MediaItem) => void;
  onResume: (item: MediaItem, epNumber?: number, seasonNumber?: number) => void;
}

export function ContinueWatchingCard({ items, onOpen, onResume }: ContinueWatchingCardProps) {
  if (items.length === 0) return null;

  return (
    <div className="glass-panel rounded-2xl p-4">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="font-display text-xs font-bold uppercase tracking-wider text-zinc-300">
          Continue Watching
        </h2>
      </div>
      <div className="flex flex-col gap-2.5">
        {items.map((item) => {
          const pct = Math.min(
            95,
            Math.round(((item.resumeMinutes || 0) / Math.max(1, item.runtimeMin)) * 100)
          );
          const epPrefix = item.resumeEpisode
            ? `${formatEpisodeCode(item.resumeEpisode, item.resumeSeason || 1, (item.seasonsCount || 1) > 1)} · `
            : '';

          return (
            <div
              key={item.id}
              className="group relative flex items-center gap-3 rounded-xl border border-white/[0.06] bg-white/[0.025] p-2 transition-colors hover:border-white/20 hover:bg-white/[0.06]"
            >
              <button
                type="button"
                onClick={() => onOpen(item)}
                aria-label={`Open ${item.title}`}
                className="absolute inset-0 z-0 rounded-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-white/40"
              />
              <div className="pointer-events-none relative z-10 h-14 w-10 shrink-0 overflow-hidden rounded-lg bg-zinc-900">
                <MediaImage src={item.poster} />
              </div>
              <div className="pointer-events-none relative z-10 min-w-0 flex-1">
                <div className="truncate text-xs font-medium text-zinc-100 group-hover:text-white">
                  {item.title}
                </div>
                <div className="mt-0.5 text-[11px] text-zinc-500">
                  {epPrefix}
                  {formatDurationMinutes(item.resumeMinutes)}
                  {item.runtimeMin > 0 ? ` / ${formatDurationMinutes(item.runtimeMin)}` : ''}
                </div>
                <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-white/10">
                  <div className="bg-accent h-full rounded-full" style={{ width: `${pct}%` }} />
                </div>
              </div>
              <button
                type="button"
                onClick={() => onResume(item, item.resumeEpisode, item.resumeSeason)}
                title="Resume"
                aria-label={`Resume ${item.title}`}
                className="relative z-10 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-white/10 text-white transition-colors hover:bg-white hover:text-black focus:outline-none focus-visible:ring-2 focus-visible:ring-white/40"
              >
                <Play className="ml-0.5 h-3.5 w-3.5 fill-current" />
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
