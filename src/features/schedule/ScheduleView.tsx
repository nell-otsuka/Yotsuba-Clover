import { useMemo, useState } from 'react';
import { CalendarCheck, CalendarX, Check, Clock, Download, Info, Loader2 } from 'lucide-react';
import type { MenuAction } from '../../components/ui/ActionMenu';
import { SMALL_BUTTON_CLASS } from '../../components/ui/buttonClasses';
import { useContextMenuTrigger } from '../../components/ui/contextMenuTrigger';
import { MediaImage } from '../../components/ui/MediaImage';
import { useMediaMenu } from '../../components/ui/MediaMenuContext';
import { SelectMenu } from '../../components/ui/SelectMenu';
import type { AutoDownloads } from '../../hooks/useAutoDownloads';
import { useFeatures } from '../../hooks/useFeatures';
import type { MediaItem, ScheduleEvent, ScheduleState } from '../../types';
import { CATEGORY_LABELS } from '../../utils/categories';
import { isEventInCollection } from '../../utils/collections';
import { formatAirDate, formatAirTime, formatCountdown, getAirDay } from '../../utils/format';
import { findScheduleMediaItem, splitSubtitle, titleOfEvent } from '../../utils/schedule';

interface ScheduleViewProps {
  events: ScheduleEvent[];
  allItems: MediaItem[];
  /** All of them when missing. */
  openCollection?: string;
  onSelectCollection: (id?: string) => void;
  onOpenItem: (item: MediaItem) => void;
  /** Opens a title that is not in the library, for those who can. */
  onOpenUnknown?: (mediaId: string) => void;
  /** Missing for people who cannot download. */
  automatic?: AutoDownloads;
  state: ScheduleState;
  onRetry: () => void;
}

function sortScheduleEvents(events: ScheduleEvent[]): ScheduleEvent[] {
  return [...events].sort((a, b) => {
    const ta = Date.parse(a.airDate);
    const tb = Date.parse(b.airDate);
    const validA = Number.isFinite(ta);
    const validB = Number.isFinite(tb);
    if (validA && validB) return ta - tb;
    if (validA) return -1;
    if (validB) return 1;
    return a.airDate.localeCompare(b.airDate);
  });
}

function groupEventsByDay(events: ScheduleEvent[]): ScheduleEvent[][] {
  const byDay = new Map<string, ScheduleEvent[]>();
  for (const event of events) {
    const day = formatAirDate(event);
    byDay.set(day, [...(byDay.get(day) ?? []), event]);
  }
  return [...byDay.values()];
}

interface AutomaticButtonProps {
  event: ScheduleEvent;
  item?: MediaItem;
  automatic: AutoDownloads;
}

/** Downloads what comes next of a title as soon as it is out. */
function AutomaticButton({ event, item, automatic }: AutomaticButtonProps) {
  const { canDownload } = useFeatures();
  const title = titleOfEvent(event, item);
  if (event.isInstalled || title.tmdbId <= 0 || !canDownload(title.format)) return null;
  const isOn = automatic.isOn(title);
  const isChanging = automatic.isChanging(title);
  const Icon = isChanging ? Loader2 : isOn ? CalendarCheck : Download;
  return (
    <button
      type="button"
      aria-label={`Download ${event.title} Automatically`}
      aria-pressed={isOn}
      title={isOn ? 'Stop Automatic Download' : 'Download Automatically'}
      disabled={isChanging || !automatic.isKnown}
      onClick={() => automatic.toggle(title)}
      className={`${SMALL_BUTTON_CLASS} w-9 ${isOn ? 'text-accent hover:text-accent' : ''}`}
    >
      <Icon className={`h-4 w-4 shrink-0 ${isChanging ? 'animate-spin' : ''}`} />
    </button>
  );
}

interface ScheduleEventCardProps {
  event: ScheduleEvent;
  allItems: MediaItem[];
  showCategory: boolean;
  onOpenItem: (item: MediaItem) => void;
  onOpenUnknown?: (mediaId: string) => void;
  automatic?: AutoDownloads;
}

function ScheduleEventCard({
  event,
  allItems,
  showCategory,
  onOpenItem,
  onOpenUnknown,
  automatic,
}: ScheduleEventCardProps) {
  const mediaMenu = useMediaMenu();
  const { canDownload } = useFeatures();
  const { code, name } = splitSubtitle(event.subtitle);
  const subtitle = [code, name].filter(Boolean).join(' ') || undefined;
  const time = formatAirTime(event);
  const media = findScheduleMediaItem(allItems, event.mediaId);
  const canOpen = Boolean(media || onOpenUnknown);
  const contextHandlers = useContextMenuTrigger(() => {
    if (media && mediaMenu) return mediaMenu.getTitleActions(media, { subtitle, onOpen: onOpenItem });
    const actions: MenuAction[] = [];
    if (onOpenUnknown) actions.push({ label: 'Open Details', icon: Info, onSelect: () => onOpenUnknown(event.mediaId) });
    const title = titleOfEvent(event, media);
    if (automatic?.isKnown && !event.isInstalled && title.tmdbId > 0 && canDownload(title.format)) {
      const isOn = automatic.isOn(title);
      actions.push({ label: isOn ? 'Stop Automatic Download' : 'Download Automatically', icon: isOn ? CalendarX : CalendarCheck, onSelect: () => automatic.toggle(title) });
    }
    return actions.length > 0 ? { title: event.title, subtitle, actions } : null;
  });
  const content = (
    <>
      <MediaImage
        src={event.poster}
        className="h-18 w-12 shrink-0 rounded-lg border border-white/10"
      />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs sm:gap-x-2">
          {showCategory && (
            <span className="whitespace-nowrap rounded bg-white/10 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-zinc-200">
              {CATEGORY_LABELS[event.category]}
            </span>
          )}
          <span className="inline-flex items-center gap-1 whitespace-nowrap font-medium text-zinc-200">
            {event.isInstalled ? (
              <Check className="h-3 w-3 text-zinc-400" />
            ) : (
              <Clock className="h-3 w-3 text-zinc-400" />
            )}
            {event.isInstalled ? 'Installed' : formatCountdown(event)}
          </span>
          {time && <span className="whitespace-nowrap text-zinc-500">{time}</span>}
        </div>
        <h3
          className={`mt-1 break-words font-display text-sm font-bold text-white${
            canOpen ? ' group-hover:underline' : ''
          }`}
        >
          {event.title}
        </h3>
        <p className="break-words text-xs text-zinc-500">
          {code && <span className="mr-2 text-zinc-300">{code}</span>}
          {name}
        </p>
      </div>
    </>
  );

  return (
    <div
      {...contextHandlers}
      className="context-menu-target glass-panel flex items-center justify-between gap-2 rounded-2xl p-3 sm:gap-4 sm:p-4"
    >
      {canOpen ? (
        <button
          type="button"
          onClick={() => (media ? onOpenItem(media) : onOpenUnknown?.(event.mediaId))}
          className="group flex min-w-0 w-full items-center gap-3 rounded-lg text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-white/40 sm:gap-4"
        >
          {content}
        </button>
      ) : (
        <div className="flex min-w-0 w-full items-center gap-3 sm:gap-4">{content}</div>
      )}
      {automatic && <AutomaticButton event={event} item={media} automatic={automatic} />}
    </div>
  );
}

interface ScheduleDaySectionProps {
  dayEvents: ScheduleEvent[];
  allItems: MediaItem[];
  showCategory: boolean;
  onOpenItem: (item: MediaItem) => void;
  onOpenUnknown?: (mediaId: string) => void;
  automatic?: AutoDownloads;
}

function ScheduleDaySection({
  dayEvents,
  allItems,
  showCategory,
  onOpenItem,
  onOpenUnknown,
  automatic,
}: ScheduleDaySectionProps) {
  const day = getAirDay(dayEvents[0]);
  return (
    <section className="flex gap-3 sm:gap-5">
      <h2 className="w-11 shrink-0 pt-1 text-center font-display sm:w-14">
        {day ? (
          <>
            <span
              className={`block text-[11px] font-bold uppercase tracking-wider ${
                day.isToday ? 'text-accent' : 'text-zinc-500'
              }`}
            >
              {day.isToday ? 'Today' : day.weekday}
            </span>
            <span className="block text-3xl font-bold leading-9 tabular-nums text-white">
              {day.date}
            </span>
            <span className="block text-[11px] font-medium text-zinc-500">{day.month}</span>
          </>
        ) : (
          <span className="text-xs font-medium text-zinc-500">No date</span>
        )}
      </h2>
      <div className="grid min-w-0 flex-1 gap-2.5 lg:grid-cols-2 lg:[&>*:last-child:nth-child(odd)]:col-span-2">
        {dayEvents.map((event) => (
          <ScheduleEventCard
            key={event.id}
            event={event}
            allItems={allItems}
            showCategory={showCategory}
            onOpenItem={onOpenItem}
            onOpenUnknown={onOpenUnknown}
            automatic={automatic}
          />
        ))}
      </div>
    </section>
  );
}

export function ScheduleView({
  events,
  allItems,
  openCollection,
  onSelectCollection,
  onOpenItem,
  onOpenUnknown,
  automatic,
  state,
  onRetry,
}: ScheduleViewProps) {
  const { collections } = useFeatures();
  const [isRetrying, setRetrying] = useState(false);
  const collectionOptions = [
    { value: 'all', label: 'All' },
    ...collections.map(({ id, name }) => ({ value: id, label: name })),
  ];
  const filter = collections.some((c) => c.id === openCollection) ? openCollection! : 'all';
  const visible = useMemo(() => {
    const collection = collections.find((c) => c.id === filter);
    const filtered = collection
      ? events.filter((e) =>
          isEventInCollection(e, findScheduleMediaItem(allItems, e.mediaId), collection)
        )
      : events;
    return sortScheduleEvents(filtered);
  }, [events, allItems, collections, filter]);

  const days = useMemo(() => groupEventsByDay(visible), [visible]);

  const renderContent = () => {
    if (state === 'loading' && !(isRetrying && visible.length > 0)) {
      return (
        <Loader2
          aria-label="Loading"
          className="mx-auto my-16 h-6 w-6 animate-spin text-zinc-500"
        />
      );
    }
    if (visible.length === 0 && state === 'failed') {
      return (
        <div className="glass-panel flex flex-col items-center gap-4 rounded-2xl px-6 py-16">
          <p className="text-sm font-medium text-zinc-200">Could not load the schedule</p>
          <button type="button" onClick={onRetry} className={SMALL_BUTTON_CLASS}>
            Try Again
          </button>
        </div>
      );
    }
    if (visible.length === 0) {
      return (
        <div className="glass-panel rounded-2xl px-6 py-16 text-center">
          <p className="text-sm font-medium text-zinc-200">Nothing Coming Up</p>
        </div>
      );
    }
    return days.map((dayEvents) => (
      <ScheduleDaySection
        key={formatAirDate(dayEvents[0])}
        dayEvents={dayEvents}
        allItems={allItems}
        showCategory={filter === 'all'}
        onOpenItem={onOpenItem}
        onOpenUnknown={onOpenUnknown}
        automatic={automatic}
      />
    ));
  };

  return (
    <div className="flex flex-col gap-5 pb-14">
      <h1 className="sr-only">Schedule</h1>
      {collectionOptions.length > 2 && (
        <div className="sm:w-fit">
          <SelectMenu
            ariaLabel="Collection"
            value={filter}
            options={collectionOptions}
            onChange={(value) => onSelectCollection(value === 'all' ? undefined : value)}
            align="left"
            fullWidth
          />
        </div>
      )}

      <div className="flex flex-col gap-6">
        {visible.length > 0 && (state === 'failed' || (isRetrying && state === 'loading')) && (
          <div className="glass-panel flex items-center justify-between gap-3 rounded-2xl px-4 py-2.5">
            <p className="text-xs text-zinc-300">Some dates could not be loaded</p>
            <button
              type="button"
              disabled={state === 'loading'}
              onClick={() => {
                setRetrying(true);
                onRetry();
              }}
              className={`${SMALL_BUTTON_CLASS} shrink-0 disabled:opacity-50`}
            >
              Try Again
            </button>
          </div>
        )}
        {renderContent()}
      </div>
    </div>
  );
}
