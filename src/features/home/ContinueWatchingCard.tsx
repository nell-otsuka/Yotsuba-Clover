import { CardCover } from '../../components/ui/CardCover';
import { ScrollRow } from '../../components/ui/ScrollRow';
import { MetaLine } from '../../components/ui/MetaLine';
import { CardWatchButton } from '../../components/ui/WatchButton';
import { MediaItem } from '../../types';
import { formatEpisodeName } from '../../utils/format';
import { formatTimeLeft } from '../../utils/watchAction';
import { resumePercent } from '../../utils/watchProgress';

interface ContinueWatchingCardProps {
  items: MediaItem[];
  onOpen: (item: MediaItem) => void;
  onWatch: (item: MediaItem) => void;
}

export function ContinueWatchingCard({ items, onOpen, onWatch }: ContinueWatchingCardProps) {
  if (items.length === 0) return null;

  return (
    <section className="flex flex-col gap-3">
      <h2 className="font-display text-base font-bold tracking-tight text-white sm:text-lg">
        Continue Watching
      </h2>
      <ScrollRow label="Continue watching" className="gap-3 sm:gap-4" arrowOffsetClass="top-[84px]">
        {items.map((item) => {
          const season = item.resumeSeason ?? 1;
          const isRewatch = item.rewatch?.seasons.includes(season);
          const code = item.resumeEpisode && formatEpisodeName(item, item.resumeEpisode, season);
          const details = [
            isRewatch && 'Rewatching',
            item.resumeMinutes ? formatTimeLeft(item) : !isRewatch && 'Next Episode',
          ].filter(Boolean);

          return (
            <div key={item.id} className="group relative w-[248px] shrink-0 sm:w-[300px]">
              <button
                type="button"
                onClick={() => onOpen(item)}
                aria-label={`Open ${item.title}`}
                className="absolute inset-0 z-0 rounded-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-white/40"
              />
              <CardCover
                src={item.backdrop || item.poster}
                className="aspect-video"
                progressPct={resumePercent(item)}
                actions={<CardWatchButton item={item} onWatch={onWatch} />}
              />
              <div className="pointer-events-none relative z-10 mt-2.5 px-0.5">
                <div className="truncate text-[13px] font-medium text-zinc-100 transition-colors group-hover:text-white">
                  {item.title}
                </div>
                <MetaLine tight className="mt-0.5 h-4 text-[11px] leading-4 text-zinc-500">
                  {code && <span className="text-zinc-300">{code}</span>}
                  {details}
                </MetaLine>
              </div>
            </div>
          );
        })}
      </ScrollRow>
    </section>
  );
}
