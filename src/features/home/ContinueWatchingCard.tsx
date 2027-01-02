import { X } from 'lucide-react';
import type { MarkChoice } from '../../api/libraryApi';
import { MARK_WATCHED } from '../../components/media/markActions';
import { CardCover } from '../../components/ui/CardCover';
import { CardMenu } from '../../components/ui/CardMenu';
import { useContextMenuTrigger } from '../../components/ui/contextMenuTrigger';
import { useMediaMenu } from '../../components/ui/MediaMenuContext';
import { ScrollRow } from '../../components/ui/ScrollRow';
import { MetaLine } from '../../components/ui/MetaLine';
import { CardWatchButton } from '../../components/ui/WatchButton';
import type { MediaItem } from '../../types';
import { formatEpisodeName } from '../../utils/format';
import { formatTimeLeft } from '../../utils/watchAction';
import { resumePercent } from '../../utils/watchProgress';

interface ContinueWatchingCardProps {
  items: MediaItem[];
  onOpen: (item: MediaItem) => void;
  onWatch: (item: MediaItem) => void;
  onMark: (item: MediaItem, choice: MarkChoice) => void;
  onLeave: (item: MediaItem) => void;
}

function ContinueWatchingTile({
  item,
  onOpen,
  onWatch,
  onMark,
  onLeave,
}: {
  item: MediaItem;
  onOpen: (item: MediaItem) => void;
  onWatch: (item: MediaItem) => void;
  onMark: (item: MediaItem, choice: MarkChoice) => void;
  onLeave: (item: MediaItem) => void;
}) {
  const mediaMenu = useMediaMenu();
  const season = item.resumeSeason ?? 1;
  const isRewatch = item.rewatch?.seasons.includes(season);
  const code = item.resumeEpisode && formatEpisodeName(item, item.resumeEpisode, season);
  const details = [
    isRewatch && 'Rewatching',
    item.resumeMinutes && formatTimeLeft(item),
  ].filter(Boolean);
  const contextHandlers = useContextMenuTrigger(
    () =>
      mediaMenu?.getTitleActions(item, {
        isContinueWatching: true,
        subtitle: code || undefined,
        onOpen,
        onWatch,
        onLeaveContinueWatching: onLeave,
      }) ?? null
  );

  return (
    <div {...contextHandlers} className="context-menu-target group relative w-[248px] shrink-0 sm:w-[300px]">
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
        <div className="truncate pr-7 text-[13px] pointer-coarse:pr-9 font-medium text-zinc-100 transition-colors group-hover:text-white">
          {item.title}
        </div>
        <MetaLine tight className="mt-0.5 h-4 text-[11px] leading-4 text-zinc-500">
          {code && <span className="text-zinc-300">{code}</span>}
          {details}
        </MetaLine>
      </div>
      <CardMenu
        ariaLabel={`More actions for ${item.title}`}
        actions={[
          {
            ...MARK_WATCHED,
            ...(code ? { label: `Mark ${code} as Watched` } : {}),
            onSelect: () =>
              onMark(item, {
                watched: true,
                episodes: item.resumeEpisode
                  ? [{ season, number: item.resumeEpisode }]
                  : undefined,
              }),
          },
          {
            label: 'Remove from Continue Watching',
            icon: X,
            onSelect: () => onLeave(item),
          },
        ]}
      />
    </div>
  );
}

export function ContinueWatchingCard({
  items,
  onOpen,
  onWatch,
  onMark,
  onLeave,
}: ContinueWatchingCardProps) {
  if (items.length === 0) return null;

  return (
    <section className="flex flex-col gap-3">
      <h2 className="font-display text-base font-bold tracking-tight text-white sm:text-lg">
        Continue Watching
      </h2>
      <ScrollRow label="Continue watching" className="gap-3 sm:gap-4" arrowOffsetClass="top-[84px]">
        {items.map((item) => (
          <ContinueWatchingTile
            key={item.id}
            item={item}
            onOpen={onOpen}
            onWatch={onWatch}
            onMark={onMark}
            onLeave={onLeave}
          />
        ))}
      </ScrollRow>
    </section>
  );
}
