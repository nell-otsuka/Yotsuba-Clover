import { useMemo, useState } from 'react';
import { Calendar, Clock, Loader2 } from 'lucide-react';
import { SMALL_BUTTON_CLASS } from '../../components/ui/buttonClasses';
import { CollectionIcon } from '../../components/ui/CollectionIcon';
import { MediaImage } from '../../components/ui/MediaImage';
import { TabStrip } from '../../components/ui/TabStrip';
import { useFeatures } from '../../hooks/useFeatures';
import { MediaItem, ScheduleEvent, ScheduleState } from '../../types';
import { CATEGORY_LABELS } from '../../utils/categories';
import { isEventInCollection } from '../../utils/collections';
import { formatAirDate, formatAirTime, formatCountdown, getAirDay } from '../../utils/format';
import { findScheduleMediaItem, splitSubtitle } from '../../utils/schedule';

interface ScheduleViewProps {
  events: ScheduleEvent[];
  allItems: MediaItem[];
  /** All of them when missing. */
  openCollection?: string;
  onSelectCollection: (id?: string) => void;
  onOpenItem: (item: MediaItem) => void;
  /** Opens a title that is not in the library, for those who can. */
  onOpenUnknown?: (mediaId: string) => void;
  state: ScheduleState;
  onRetry: () => void;
}

export function ScheduleView({
  events,
  allItems,
  openCollection,
  onSelectCollection,
  onOpenItem,
  onOpenUnknown,
  state,
  onRetry,
}: ScheduleViewProps) {
  const { collections } = useFeatures();
  const [isRetrying, setRetrying] = useState(false);
  const tabs = [
    { id: 'all', name: 'All', icon: '' },
    ...collections.map(({ id, name, icon }) => ({ id, name, icon })),
  ];
  const filter = collections.some((c) => c.id === openCollection) ? openCollection! : 'all';
  const visible = useMemo(() => {
    const collection = collections.find((c) => c.id === filter);
    const filtered = collection
      ? events.filter((e) =>
          isEventInCollection(e, findScheduleMediaItem(allItems, e.mediaId), collection)
        )
      : events;
    return [...filtered].sort((a, b) => {
      const ta = Date.parse(a.airDate);
      const tb = Date.parse(b.airDate);
      const validA = Number.isFinite(ta);
      const validB = Number.isFinite(tb);
      if (validA && validB) return ta - tb;
      if (validA) return -1;
      if (validB) return 1;
      return a.airDate.localeCompare(b.airDate);
    });
  }, [events, allItems, collections, filter]);

  const days = useMemo(() => {
    const byDay = new Map<string, ScheduleEvent[]>();
    for (const event of visible) {
      const day = formatAirDate(event);
      byDay.set(day, [...(byDay.get(day) ?? []), event]);
    }
    return [...byDay.values()];
  }, [visible]);

  return (
    <div className="flex flex-col gap-5 pb-14">
      {tabs.length > 2 && (
        <TabStrip>
          {tabs.map((f) => {
            const Icon = f.icon ? CollectionIcon : Calendar;
            return (
              <button
                key={f.id}
                onClick={() => onSelectCollection(f.id === 'all' ? undefined : f.id)}
                className={`inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-1.5 py-1.5 text-xs font-semibold transition-colors sm:px-3 ${
                  filter === f.id ? 'bg-accent text-accent-fg' : 'text-zinc-400 hover:text-zinc-100'
                }`}
              >
                <Icon name={f.icon} className="h-3.5 w-3.5 max-sm:hidden" />
                {f.name}
              </button>
            );
          })}
        </TabStrip>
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
        {state === 'loading' && !(isRetrying && visible.length > 0) ? (
          <Loader2
            aria-label="Loading"
            className="mx-auto my-16 h-6 w-6 animate-spin text-zinc-500"
          />
        ) : visible.length === 0 && state === 'failed' ? (
          <div className="glass-panel flex flex-col items-center gap-4 rounded-2xl px-6 py-16">
            <p className="text-sm font-medium text-zinc-200">Could not load the schedule</p>
            <button type="button" onClick={onRetry} className={SMALL_BUTTON_CLASS}>
              Try Again
            </button>
          </div>
        ) : visible.length === 0 ? (
          <div className="glass-panel rounded-2xl px-6 py-16 text-center">
            <p className="text-sm font-medium text-zinc-200">Nothing Coming Up</p>
          </div>
        ) : (
          days.map((dayEvents) => {
            const day = getAirDay(dayEvents[0]);
            return (
              <section key={formatAirDate(dayEvents[0])} className="flex gap-3 sm:gap-5">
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
                      <span className="block text-[11px] font-medium text-zinc-500">
                        {day.month}
                      </span>
                    </>
                  ) : (
                    <span className="text-xs font-medium text-zinc-500">No date</span>
                  )}
                </h2>
                <div className="grid min-w-0 flex-1 gap-2.5 lg:grid-cols-2 lg:[&>*:last-child:nth-child(odd)]:col-span-2">
                  {dayEvents.map((ev) => {
                    const { code, name } = splitSubtitle(ev.subtitle);
                    const time = formatAirTime(ev);
                    const media = findScheduleMediaItem(allItems, ev.mediaId);
                    const canOpen = Boolean(media || onOpenUnknown);
                    const content = (
                      <>
                        <MediaImage
                          src={ev.poster}
                          className="h-18 w-12 shrink-0 rounded-lg border border-white/10"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 whitespace-nowrap text-xs sm:gap-2">
                            {filter === 'all' && (
                              <span className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-zinc-200">
                                {CATEGORY_LABELS[ev.category]}
                              </span>
                            )}
                            <span className="inline-flex items-center gap-1 font-medium text-zinc-200">
                              <Clock className="h-3 w-3 text-zinc-400" />
                              {formatCountdown(ev)}
                            </span>
                            {time && <span className="text-zinc-500">{time}</span>}
                          </div>
                          <h3
                            className={`mt-1 font-display text-sm font-bold text-white${
                              canOpen ? ' group-hover:underline' : ''
                            }`}
                          >
                            {ev.title}
                          </h3>
                          <p className="text-xs text-zinc-500">
                            {code && <span className="mr-2 text-zinc-300">{code}</span>}
                            {name}
                          </p>
                        </div>
                      </>
                    );
                    return (
                      <div
                        key={ev.id}
                        className="glass-panel flex flex-col justify-between gap-4 rounded-2xl p-3 sm:p-4 sm:flex-row sm:items-center"
                      >
                        {canOpen ? (
                          <button
                            type="button"
                            onClick={() => (media ? onOpenItem(media) : onOpenUnknown?.(ev.mediaId))}
                            className="group flex min-w-0 w-full items-center gap-4 rounded-lg text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-white/40"
                          >
                            {content}
                          </button>
                        ) : (
                          <div className="flex items-center gap-4">{content}</div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </section>
            );
          })
        )}
      </div>
    </div>
  );
}
