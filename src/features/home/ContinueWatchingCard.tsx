import { Play } from 'lucide-react';
import { MediaImage } from '../../components/ui/MediaImage';
import { ScrollRow } from '../../components/ui/ScrollRow';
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
    <section className="flex flex-col gap-3">
      <h2 className="font-display text-base font-bold tracking-tight text-white sm:text-lg">
        Continue Watching
      </h2>
      <ScrollRow
        label="Continue watching"
        className="-mx-3.5 gap-3 px-3.5 sm:mx-0 sm:gap-4 sm:px-0"
        arrowOffsetClass="top-[84px]"
      >
        {items.map((item) => {
          const pct = Math.min(
            95,
            Math.round(((item.resumeMinutes || 0) / Math.max(1, item.runtimeMin)) * 100)
          );
          const season = item.resumeSeason ?? 1;
          const episode = item.episodes?.find(
            (ep) => ep.number === item.resumeEpisode && (ep.season ?? 1) === season
          );
          const epPrefix = item.resumeEpisode
            ? `${formatEpisodeCode(item.resumeEpisode, season, (item.seasonsCount || 1) > 1)} · `
            : '';

          return (
            <div key={item.id} className="group relative w-[248px] shrink-0 sm:w-[300px]">
              <button
                type="button"
                onClick={() => onOpen(item)}
                aria-label={`Open ${item.title}`}
                className="absolute inset-0 z-0 rounded-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-white/40"
              />
              <div className="pointer-events-none relative z-10 aspect-video overflow-hidden rounded-xl border border-white/[0.08] bg-zinc-900 transition-[border-color,box-shadow] duration-300 group-hover:border-white/25 group-hover:shadow-[0_14px_38px_-12px_rgba(0,0,0,0.85)]">
                <MediaImage
                  src={episode?.still || item.backdrop || item.poster}
                  imgClassName="h-full w-full object-cover transition-[transform,opacity] duration-500 ease-out group-hover:scale-[1.04]"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/10 to-transparent" />
                <button
                  type="button"
                  onClick={() => onResume(item, item.resumeEpisode, item.resumeSeason)}
                  title="Resume"
                  aria-label={`Resume ${item.title}`}
                  className="pointer-events-auto absolute bottom-3.5 left-3 flex h-10 w-10 items-center justify-center rounded-full border border-white/20 bg-black/55 text-white backdrop-blur-md transition-colors hover:border-transparent hover:bg-accent hover:text-accent-fg focus:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
                >
                  <Play className="ml-0.5 h-4 w-4 fill-current" />
                </button>
                <div className="absolute inset-x-0 bottom-0 h-1 bg-white/20">
                  <div className="bg-accent h-full" style={{ width: `${pct}%` }} />
                </div>
              </div>
              <div className="pointer-events-none relative z-10 mt-2.5 px-0.5">
                <div className="truncate text-[13px] font-medium text-zinc-100 group-hover:text-white">
                  {item.title}
                </div>
                <div className="mt-0.5 text-[11px] text-zinc-500">
                  {epPrefix}
                  {formatDurationMinutes(item.resumeMinutes)}
                  {item.runtimeMin > 0 ? ` / ${formatDurationMinutes(item.runtimeMin)}` : ''}
                </div>
              </div>
            </div>
          );
        })}
      </ScrollRow>
    </section>
  );
}
