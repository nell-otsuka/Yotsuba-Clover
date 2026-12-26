import { ReactNode } from 'react';
import { ChevronRight } from 'lucide-react';
import { MediaImage } from '../../components/ui/MediaImage';
import { MediaMetaBar } from '../../components/ui/MediaMetaBar';
import { MetaLine } from '../../components/ui/MetaLine';
import { EpisodeItem, MediaItem } from '../../types';
import { formatDurationMinutes, formatReleaseDate } from '../../utils/format';

interface TouchWatchInfoProps {
  item: MediaItem;
  /** Missing for a movie. */
  episode?: EpisodeItem;
  episodeCode?: string;
  menu?: ReactNode;
  onOpenDetails: () => void;
}

/** What is playing, under the player on phones and tablets. The player holds the way back. */
export function TouchWatchInfo({
  item,
  episode,
  episodeCode,
  menu,
  onOpenDetails,
}: TouchWatchInfoProps) {
  const overview = (episode ?? item).overview.trim();

  return (
    <div className="flex flex-col gap-4">
      {episode ? (
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <MetaLine className="text-xs text-zinc-400">
              <span className="font-mono font-semibold text-white [word-spacing:-0.3em]">{episodeCode}</span>
              {episode.durationMin > 0 && formatDurationMinutes(episode.durationMin)}
              {episode.airDate && formatReleaseDate(episode.airDate)}
            </MetaLine>
            <h1 className="mt-1.5 font-display text-xl font-bold tracking-tight text-white sm:text-2xl">
              {episode.title}
            </h1>
          </div>
          {menu}
        </div>
      ) : (
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onOpenDetails}
            className="flex min-w-0 flex-1 items-center gap-4 text-left"
          >
            <MediaImage
              src={item.poster}
              className="aspect-[2/3] w-[84px] shrink-0 rounded-xl border border-white/10 sm:w-24"
            />
            <span className="min-w-0 flex-1">
              <span className="flex items-center justify-between gap-2 font-display text-xl font-bold tracking-tight text-white sm:text-2xl">
                {item.title}
                <ChevronRight className="h-5 w-5 shrink-0 text-zinc-500" />
              </span>
              <MediaMetaBar item={item} showRewatch className="mt-1.5" />
              {item.genres.length > 0 && (
                <span className="mt-2.5 flex flex-wrap gap-1.5">
                  {item.genres.map((g) => (
                    <span
                      key={g}
                      className="rounded-lg border border-white/10 bg-white/[0.04] px-2 py-1 text-[11px] font-medium text-zinc-300"
                    >
                      {g}
                    </span>
                  ))}
                </span>
              )}
            </span>
          </button>
          {menu}
        </div>
      )}

      {overview && <p className="max-w-3xl text-sm leading-relaxed text-zinc-300">{overview}</p>}

      {episode && (
        <button
          type="button"
          onClick={onOpenDetails}
          className="glass-panel flex items-center gap-3 rounded-2xl p-3 text-left"
        >
          <MediaImage
            src={item.poster}
            className="h-16 w-11 shrink-0 rounded-lg border border-white/10"
          />
          <span className="min-w-0 flex-1">
            <span className="mb-1 block truncate text-sm font-semibold text-white">
              {item.title}
            </span>
            <MediaMetaBar item={item} showRewatch />
          </span>
          <ChevronRight className="h-5 w-5 shrink-0 text-zinc-500" />
        </button>
      )}
    </div>
  );
}
