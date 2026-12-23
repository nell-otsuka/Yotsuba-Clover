import { Clock, Star } from 'lucide-react';
import { formatDurationMinutes, formatReleaseDate } from '../../utils/format';

interface MediaMetaBarProps {
  year?: string;
  releaseDate?: string;
  rating: number;
  runtimeMin?: number;
  seasonsCount?: number;
  episodesCount?: number;
  className?: string;
}

export function MediaMetaBar({
  year,
  releaseDate,
  rating,
  runtimeMin = 0,
  seasonsCount,
  episodesCount,
  className = '',
}: MediaMetaBarProps) {
  const dateLabel = formatReleaseDate(releaseDate, year);

  return (
    <div className={`flex flex-wrap items-center gap-2 text-xs text-zinc-400 ${className}`}>
      {dateLabel && <span className="text-zinc-200">{dateLabel}</span>}
      {rating > 0 && (
        <>
          {dateLabel && <span>•</span>}
          <span className="inline-flex items-center gap-1 font-semibold text-white">
            <Star className="h-3.5 w-3.5 fill-white text-white" />
            {rating.toFixed(1)}
          </span>
        </>
      )}
      {runtimeMin > 0 && (
        <>
          {(dateLabel || rating > 0) && <span>•</span>}
          <span className="inline-flex items-center gap-1 text-zinc-300">
            <Clock className="h-3.5 w-3.5 text-zinc-500" />
            {formatDurationMinutes(runtimeMin)}
          </span>
        </>
      )}
      {Boolean(episodesCount) && (
        <>
          {(dateLabel || rating > 0 || runtimeMin > 0) && <span>•</span>}
          <span className="text-zinc-300">
            {seasonsCount ? `${seasonsCount} Season${seasonsCount > 1 ? 's' : ''} · ` : ''}
            {episodesCount} Episodes
          </span>
        </>
      )}
    </div>
  );
}
