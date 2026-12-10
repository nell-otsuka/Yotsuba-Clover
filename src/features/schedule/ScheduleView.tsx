import { useState } from 'react';
import { Bell, BellOff, Calendar, Clock, Film, Sparkles, Tv } from 'lucide-react';
import { CategoryTab, MediaItem, ScheduleEvent } from '../../types';
import { formatAirDate } from '../../utils/format';

interface ScheduleViewProps {
  events: ScheduleEvent[];
  allItems: MediaItem[];
  isAdmin: boolean;
  onToggleMonitor: (eventId: string) => void;
  onOpenItem: (item: MediaItem) => void;
}

export function ScheduleView({
  events,
  allItems,
  isAdmin,
  onToggleMonitor,
  onOpenItem,
}: ScheduleViewProps) {
  const [filter, setFilter] = useState<'all' | CategoryTab>('all');
  const visible = events.filter((e) => (filter === 'all' ? true : e.category === filter));

  return (
    <div className="flex flex-col gap-5 pb-14">
      <div className="flex flex-wrap items-center gap-2">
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
              className={`inline-flex h-9 items-center gap-1.5 rounded-xl border px-3.5 text-xs font-semibold transition-colors ${
                filter === f.id
                  ? 'bg-accent text-accent-fg border-transparent'
                  : 'border-white/[0.08] bg-white/[0.035] text-zinc-300 hover:bg-white/[0.08] hover:text-white'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {f.label}
            </button>
          );
        })}
      </div>

      <div className="flex flex-col gap-2.5">
        {visible.length === 0 ? (
          <div className="glass-panel rounded-2xl px-6 py-12 text-center">
            <p className="text-sm font-medium text-zinc-300">No upcoming releases in the next 3 weeks</p>
            <p className="mt-1 text-xs text-zinc-500">
              Airing episodes and upcoming movies tracked in Sonarr &amp; Radarr appear here automatically.
            </p>
          </div>
        ) : (
          visible.map((ev) => {
          const media = allItems.find((m) => m.id === ev.mediaId);
          return (
            <div
              key={ev.id}
              className="glass-panel flex flex-col justify-between gap-4 rounded-2xl p-4 transition-colors hover:border-white/15 sm:flex-row sm:items-center"
            >
              <div
                role={media ? 'button' : undefined}
                onClick={() => media && onOpenItem(media)}
                className="flex items-center gap-4"
              >
                <img
                  src={ev.poster}
                  alt={ev.title}
                  className="h-18 w-12 shrink-0 rounded-lg border border-white/10 object-cover"
                />
                <div>
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-zinc-200">
                      {ev.category}
                    </span>
                    <span className="inline-flex items-center gap-1 font-medium text-zinc-200">
                      <Clock className="h-3 w-3 text-zinc-400" />
                      {ev.countdown}
                    </span>
                    <span className="text-zinc-500">· {formatAirDate(ev)}</span>
                  </div>
                  <h3 className="mt-1 font-display text-sm font-bold text-white hover:underline">
                    {ev.title}
                  </h3>
                  <p className="text-xs text-zinc-400">{ev.subtitle}</p>
                </div>
              </div>

              {isAdmin && (
                <button
                  onClick={() => onToggleMonitor(ev.id)}
                  className={`inline-flex h-9 shrink-0 items-center gap-2 rounded-xl border px-4 text-xs font-semibold transition-colors ${
                    ev.monitored
                      ? 'bg-accent text-accent-fg border-transparent'
                      : 'border-white/12 bg-white/[0.04] text-zinc-300 hover:bg-white/10'
                  }`}
                >
                  {ev.monitored ? (
                    <>
                      <Bell className="h-3.5 w-3.5" />
                      Auto-Grab On
                    </>
                  ) : (
                    <>
                      <BellOff className="h-3.5 w-3.5" />
                      Monitor
                    </>
                  )}
                </button>
              )}
            </div>
          );
        })
        )}
      </div>
    </div>
  );
}
