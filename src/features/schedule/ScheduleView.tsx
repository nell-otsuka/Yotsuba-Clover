import { useMemo, useState } from 'react';
import { Calendar, Clock, Film, Sparkles, Tv } from 'lucide-react';
import { MediaImage } from '../../components/ui/MediaImage';
import { CategoryTab, MediaItem, ScheduleEvent } from '../../types';
import { formatAirDate, formatAirTime, getAirDay } from '../../utils/format';
import { findScheduleMediaItem } from '../../utils/schedule';

interface ScheduleViewProps {
  events: ScheduleEvent[];
  allItems: MediaItem[];
  onOpenItem: (item: MediaItem) => void;
}

export function ScheduleView({ events, allItems, onOpenItem }: ScheduleViewProps) {
  const [filter, setFilter] = useState<'all' | CategoryTab>('all');
  const visible = useMemo(() => {
    const filtered = filter === 'all' ? events : events.filter((e) => e.category === filter);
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
  }, [events, filter]);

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
      <div className="grid auto-cols-fr grid-flow-col rounded-xl border border-white/[0.08] bg-white/[0.025] p-1 sm:flex sm:w-fit">
        {(
          [
            { id: 'all', label: 'All Upcoming', icon: Calendar },
            { id: 'anime', label: 'Anime', icon: Sparkles },
            { id: 'movies', label: 'Movies', icon: Film },
            { id: 'tv', label: 'TV Shows', icon: Tv },
          ] as const
        ).map((f) => {
          const Icon = f.icon;
          return (
            <button
              key={f.id}
              onClick={() => setFilter(f.id)}
              className={`inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-1 py-1.5 text-xs font-semibold transition-colors sm:px-3 ${
                filter === f.id ? 'bg-accent text-accent-fg' : 'text-zinc-400 hover:text-zinc-100'
              }`}
            >
              <Icon className="h-3.5 w-3.5 max-sm:hidden" />
              {f.label}
            </button>
          );
        })}
      </div>

      <div className="flex flex-col gap-6">
        {visible.length === 0 ? (
          <div className="glass-panel rounded-2xl px-6 py-12 text-center">
            <p className="text-sm font-medium text-zinc-300">
              No upcoming releases in the next 3 weeks
            </p>
            <p className="mt-1 text-xs text-zinc-500">
              Upcoming episodes and movies in your library appear here automatically.
            </p>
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
                    const time = formatAirTime(ev);
                    const media = findScheduleMediaItem(allItems, ev.mediaId);
                    const content = (
                      <>
                        <MediaImage
                          src={ev.poster}
                          className="h-18 w-12 shrink-0 rounded-lg border border-white/10"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 whitespace-nowrap text-xs sm:gap-2">
                            <span className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-zinc-200">
                              {ev.category}
                            </span>
                            <span className="inline-flex items-center gap-1 font-medium text-zinc-200">
                              <Clock className="h-3 w-3 text-zinc-400" />
                              {ev.countdown}
                            </span>
                            {time && <span className="text-zinc-500">· {time}</span>}
                          </div>
                          <h3
                            className={`mt-1 font-display text-sm font-bold text-white${
                              media ? ' group-hover:underline' : ''
                            }`}
                          >
                            {ev.title}
                          </h3>
                          <p className="text-xs text-zinc-400">{ev.subtitle}</p>
                        </div>
                      </>
                    );
                    return (
                      <div
                        key={ev.id}
                        className="glass-panel flex flex-col justify-between gap-4 rounded-2xl p-3 sm:p-4 transition-colors hover:border-white/15 sm:flex-row sm:items-center"
                      >
                        {media ? (
                          <button
                            type="button"
                            onClick={() => onOpenItem(media)}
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
