import { CARD_BUTTON_CLASS, CardCover, PlayIcon } from '../../components/ui/CardCover';
import { ScrollRow } from '../../components/ui/ScrollRow';
import { MediaItem } from '../../types';
import { formatDurationMinutes, formatEpisodeCode, hasSeveralSeasons } from '../../utils/format';
import { resumePercent } from '../../utils/watchProgress';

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
      <ScrollRow label="Continue watching" className="gap-3 sm:gap-4" arrowOffsetClass="top-[84px]">
        {items.map((item) => {
          const length = item.resumeRuntimeMin;
          const season = item.resumeSeason ?? 1;
          const episode = item.episodes?.find(
            (ep) => ep.number === item.resumeEpisode && (ep.season ?? 1) === season
          );
          const time = item.resumeMinutes
            ? `${formatDurationMinutes(item.resumeMinutes)}${length ? ` / ${formatDurationMinutes(length)}` : ''}`
            : item.rewatch?.seasons.includes(season)
              ? 'Rewatch'
              : 'Next Episode';
          const action = item.resumeMinutes ? 'Resume' : 'Watch';

          return (
            <div key={item.id} className="group relative w-[248px] shrink-0 sm:w-[300px]">
              <button
                type="button"
                onClick={() => onOpen(item)}
                aria-label={`Open ${item.title}`}
                className="absolute inset-0 z-0 rounded-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-white/40"
              />
              <CardCover
                src={episode?.still || item.backdrop || item.poster}
                className="aspect-video"
                progressPct={resumePercent(item)}
                actions={
                  <button
                    type="button"
                    onClick={() => onResume(item, item.resumeEpisode, item.resumeSeason)}
                    title={action}
                    aria-label={`${action} ${item.title}`}
                    className={`bg-accent text-accent-fg ${CARD_BUTTON_CLASS}`}
                  >
                    <PlayIcon />
                  </button>
                }
              />
              <div className="pointer-events-none relative z-10 mt-2.5 px-0.5">
                <div className="truncate text-[13px] font-medium text-zinc-100 group-hover:text-white">
                  {item.title}
                </div>
                <div className="mt-0.5 text-[11px] text-zinc-500">
                  {item.resumeEpisode
                    ? `${formatEpisodeCode(item.resumeEpisode, season, hasSeveralSeasons(item))} · `
                    : ''}
                  {time}
                </div>
              </div>
            </div>
          );
        })}
      </ScrollRow>
    </section>
  );
}
