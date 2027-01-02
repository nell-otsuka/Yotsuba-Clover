import { Check, ChevronRight } from 'lucide-react';
import { CardCover } from '../../components/ui/CardCover';
import { useContextMenuTrigger } from '../../components/ui/contextMenuTrigger';
import { DownloadBadge } from '../../components/ui/DownloadBadge';
import { useMediaMenu } from '../../components/ui/MediaMenuContext';
import { ScrollRow } from '../../components/ui/ScrollRow';
import type { MediaItem } from '../../types';
import { summarizeDownloads } from '../../utils/downloads';
import { formatReleaseDate, formatSeason } from '../../utils/format';
import { toSeasonItem } from '../../utils/seasonItem';
import type { SeasonGroup } from '../../utils/seasons';

interface SeasonRowProps {
  item: MediaItem;
  seasonGroups: SeasonGroup[];
  onOpenSeason: (season: number | 'all') => void;
}

function describeSeason(group: SeasonGroup, season: MediaItem): string {
  if (group.downloadedCount === group.total) return group.total === 1 ? '1 Episode' : `${group.total} Episodes`;
  if (group.downloadedCount > 0) return `${group.downloadedCount} / ${group.total} Installed`;
  return season.releaseStatus === 'Upcoming'
    ? formatReleaseDate(season.releaseDate, season.year) || 'Not Released'
    : 'Not Installed';
}

function SeasonTile({
  item,
  group,
  onOpenSeason,
}: {
  item: MediaItem;
  group: SeasonGroup;
  onOpenSeason: (season: number | 'all') => void;
}) {
  const mediaMenu = useMediaMenu();
  const season = toSeasonItem(item, group);
  const seen = group.episodes.filter((e) => e.watched).length;
  const isDone = seen === group.total;
  const download = summarizeDownloads(season.downloads);
  const contextHandlers = useContextMenuTrigger(
    () => mediaMenu?.getSeasonActions(item, group, { onOpenSeason }) ?? null
  );
  return (
    <button
      {...contextHandlers}
      type="button"
      onClick={() => onOpenSeason(group.seasonNum)}
      className="context-menu-target group w-[164px] shrink-0 rounded-xl text-left outline-none focus-visible:ring-2 focus-visible:ring-white/40 sm:w-[168px]"
    >
      <CardCover
        src={season.poster}
        className="aspect-[2/3]"
        progressPct={isDone ? 0 : (seen / group.total) * 100}
      >
        {group.downloadedCount === 0 && (
          <span className="absolute inset-0 bg-black/50 transition-opacity duration-300 group-hover:opacity-0" />
        )}
        <DownloadBadge download={download} />
        {seen > 0 && !download && (
          <span
            role="img"
            aria-label={isDone ? 'Watched' : `${seen} of ${group.total} watched`}
            className="absolute left-2 top-2 rounded-md bg-black/80 px-1.5 py-1 text-[11px] font-semibold leading-3 tabular-nums text-white"
          >
            {isDone ? (
              <Check className="h-3 w-3" strokeWidth={3} />
            ) : (
              `${seen} / ${group.total}`
            )}
          </span>
        )}
      </CardCover>
      <span className="mt-2.5 block truncate px-0.5 text-[13px] font-medium text-zinc-100 transition-colors group-hover:text-white">
        {formatSeason(group.seasonNum)}
      </span>
      <span className="mt-1 block truncate px-0.5 text-[11px] leading-4 text-zinc-500">
        {describeSeason(group, season)}
      </span>
    </button>
  );
}

/** Every season of a title as a card that opens its page, specials last. */
export function SeasonRow({ item, seasonGroups, onOpenSeason }: SeasonRowProps) {
  return (
    <section className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-4">
        <h2 className="font-display text-base font-bold tracking-tight text-white sm:text-lg">
          Seasons
        </h2>
        <button
          type="button"
          onClick={() => onOpenSeason('all')}
          className="inline-flex items-center gap-1 text-xs font-medium text-zinc-400 transition-colors hover:text-white"
        >
          All Episodes
          <ChevronRight className="h-3 w-3" />
        </button>
      </div>
      <ScrollRow label="Seasons" className="gap-4" arrowOffsetClass="top-[123px] sm:top-[126px]">
        {seasonGroups.map((group) => (
          <SeasonTile key={group.seasonNum} item={item} group={group} onOpenSeason={onOpenSeason} />
        ))}
      </ScrollRow>
    </section>
  );
}
