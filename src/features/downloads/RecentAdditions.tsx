import { useEffect, useState } from 'react';
import { CARD_BUTTON_CLASS, CardCover, PlayIcon } from '../../components/ui/CardCover';
import { ScrollRow } from '../../components/ui/ScrollRow';
import { MediaItem } from '../../types';
import { formatAgo, formatEpisodes, RecentAddition } from '../../utils/downloads';
import { formatSeason } from '../../utils/format';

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
    <ScrollRow
      label="Recently added"
      className="gap-4"
      arrowOffsetClass="top-[114px] sm:top-[126px]"
    >
      {additions.map(({ item, title, season, episodes, addedAt }) => (
        <div
          key={`${title}-${season}-${addedAt}`}
          className="group relative w-[164px] shrink-0 sm:w-[168px]"
        >
          <button
            type="button"
            onClick={() => item && onOpenItem(item)}
            disabled={!item}
            aria-label={`Open ${title}`}
            className="absolute inset-0 rounded-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-white/40"
          />
          <CardCover
            src={item?.poster}
            className="aspect-[2/3]"
            actions={
              item && (
                <button
                  type="button"
                  onClick={() => onWatchItem(item, episodes[0], season ?? undefined)}
                  title="Watch Now"
                  aria-label={`Watch ${title}`}
                  className={`bg-accent text-accent-fg ${CARD_BUTTON_CLASS}`}
                >
                  <PlayIcon />
                </button>
              )
            }
          />
          <div className="pointer-events-none relative mt-2.5 flex flex-col gap-0.5 px-0.5">
            <h3 className="truncate text-[13px] font-medium text-zinc-100">{title}</h3>
            <p className="truncate text-[11px] text-zinc-400">
              {season === null ? 'Movie' : `${formatSeason(season)} · ${formatEpisodes(episodes)}`}
            </p>
            <p className="text-[11px] text-zinc-500">
              {item ? formatAgo(addedAt, now) : 'Almost ready'}
            </p>
          </div>
        </div>
      ))}
    </ScrollRow>
  );
}
