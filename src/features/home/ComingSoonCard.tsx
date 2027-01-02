import { ArrowRight, Calendar, Info } from 'lucide-react';
import { useContextMenuTrigger } from '../../components/ui/contextMenuTrigger';
import { useMediaMenu } from '../../components/ui/MediaMenuContext';
import { MediaImage } from '../../components/ui/MediaImage';
import { ScrollRow } from '../../components/ui/ScrollRow';
import type { MediaItem, ScheduleEvent } from '../../types';
import { formatCountdown } from '../../utils/format';
import { findScheduleMediaItem, splitSubtitle } from '../../utils/schedule';

interface ComingSoonCardProps {
  events: ScheduleEvent[];
  allItems: MediaItem[];
  onOpenItem: (item: MediaItem) => void;
  /** Opens a title that is not in the library, for those who can. */
  onOpenUnknown?: (mediaId: string) => void;
  onGoToSchedule: () => void;
}

function ComingSoonTile({
  ev,
  target,
  onOpenItem,
  onOpenUnknown,
}: {
  ev: ScheduleEvent;
  target: MediaItem | undefined;
  onOpenItem: (item: MediaItem) => void;
  onOpenUnknown?: (mediaId: string) => void;
}) {
  const mediaMenu = useMediaMenu();
  const { code, name } = splitSubtitle(ev.subtitle, true);
  const subtitle = [code, name].filter(Boolean).join(' ') || undefined;
  const contextHandlers = useContextMenuTrigger(() => {
    if (target && mediaMenu) {
      return mediaMenu.getTitleActions(target, { subtitle, onOpen: onOpenItem });
    }
    if (!onOpenUnknown) return null;
    return {
      title: ev.title,
      subtitle,
      actions: [{ label: 'Open Details', icon: Info, onSelect: () => onOpenUnknown(ev.mediaId) }],
    };
  });

  return (
    <button
      {...contextHandlers}
      type="button"
      disabled={!target && !onOpenUnknown}
      onClick={() => (target ? onOpenItem(target) : onOpenUnknown?.(ev.mediaId))}
      className="context-menu-target flex w-[248px] shrink-0 items-center gap-3 rounded-xl border border-white/[0.06] bg-white/[0.02] p-2 text-left transition-colors enabled:hover:border-white/20 enabled:hover:bg-white/[0.06]"
    >
      <MediaImage
        src={ev.poster}
        className="h-12 w-8 shrink-0 rounded-md border border-white/10"
      />
      <div className="min-w-0 flex-1">
        <div className="truncate text-xs font-medium text-zinc-100">{ev.title}</div>
        <div className="truncate text-[11px] text-zinc-500">
          {code && <span className="mr-2 text-zinc-300">{code}</span>}
          {name}
        </div>
        <div className="mt-0.5 flex items-center gap-1 text-[10px] text-zinc-400">
          <Calendar className="h-2.5 w-2.5" />
          {formatCountdown(ev)}
        </div>
      </div>
    </button>
  );
}

export function ComingSoonCard({
  events,
  allItems,
  onOpenItem,
  onOpenUnknown,
  onGoToSchedule,
}: ComingSoonCardProps) {
  if (events.length === 0) return null;

  return (
    <section className="flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <h2 className="font-display text-base font-bold tracking-tight text-white sm:text-lg">
          Coming Soon
        </h2>
        <button
          type="button"
          onClick={onGoToSchedule}
          className="inline-flex items-center gap-0.5 text-xs font-medium text-zinc-400 transition-colors hover:text-white"
        >
          Schedule
          <ArrowRight className="h-3 w-3" />
        </button>
      </div>
      <ScrollRow label="Coming soon" className="gap-3" arrowOffsetClass="top-9">
        {events.map((ev) => (
          <ComingSoonTile
            key={ev.id}
            ev={ev}
            target={findScheduleMediaItem(allItems, ev.mediaId)}
            onOpenItem={onOpenItem}
            onOpenUnknown={onOpenUnknown}
          />
        ))}
      </ScrollRow>
    </section>
  );
}
