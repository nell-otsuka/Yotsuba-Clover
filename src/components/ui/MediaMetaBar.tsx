import { Clock, Star } from 'lucide-react';
import { formatDurationMinutes } from '../../utils/format';

interface MediaMetaBarProps {
  year?: string;
  rating: number;
  runtimeMin?: number;
  seasonsCount?: number;
  episodesCount?: number;
  className?: string;
}

export function MediaMetaBar({
  year,
  rating,
  runtimeMin = 0,
  seasonsCount,
  episodesCount,
  className = '',
}: MediaMetaBarProps) {
  return (
    <div className={`flex flex-wrap items-center gap-2 text-xs text-zinc-400 ${className}`}>
      {year && (
        <>
          <span className="text-zinc-200">{year}</span>
          <span>•</span>
        </>
      )}
      <span className="inline-flex items-center gap-1 font-semibold text-white">
        <Star className="h-3.5 w-3.5 fill-white text-white" />
        {rating.toFixed(1)}
      </span>
      {runtimeMin > 0 && (
        <>
          <span>•</span>
          <span className="inline-flex items-center gap-1 text-zinc-300">
            <Clock className="h-3.5 w-3.5 text-zinc-500" />
            {formatDurationMinutes(runtimeMin)}
          </span>
        </>
      )}
      {episodesCount && (
        <>
          <span>•</span>
          <span className="text-zinc-300">
            {seasonsCount ? `${seasonsCount} Season${seasonsCount > 1 ? 's' : ''} · ` : ''}
            {episodesCount} Episodes
          </span>
        </>
      )}
    </div>
  );
}
