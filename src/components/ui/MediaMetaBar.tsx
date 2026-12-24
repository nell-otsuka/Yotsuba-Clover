import { Clock } from 'lucide-react';
import { MediaItem } from '../../types';
import {
  formatDurationMinutes,
  formatReleaseDate,
  formatSeriesLength,
  isMovieFormat,
} from '../../utils/format';
import { MetaLine } from './MetaLine';
import { RatingLabel } from './RatingLabel';

interface MediaMetaBarProps {
  item: MediaItem;
  className?: string;
}

/** The facts of a whole title, also about what is not installed. */
export function MediaMetaBar({ item, className = '' }: MediaMetaBarProps) {
  const dateLabel = formatReleaseDate(item.releaseDate, item.year);
  const seriesLength = formatSeriesLength(item);

  return (
    <MetaLine className={`text-xs text-zinc-400 ${className}`}>
      {dateLabel && <span className="text-zinc-200">{dateLabel}</span>}
      {item.rating > 0 && (
        <RatingLabel
          rating={item.rating}
          votes={item.ratingVotes}
          showSource
          className="font-semibold text-white"
        />
      )}
      {/* Every episode shows its own length */}
      {isMovieFormat(item.format) && item.runtimeMin > 0 && (
        <span className="inline-flex items-center gap-1 text-zinc-300">
          <Clock className="h-3.5 w-3.5 text-zinc-500" />
          {formatDurationMinutes(item.runtimeMin)}
        </span>
      )}
      {seriesLength && (
        <span className="text-zinc-300">
          {seriesLength}
          {(item.seasonsCount ?? 0) > 1 && item.episodesCount
            ? ` · ${item.episodesCount} Episodes`
            : ''}
        </span>
      )}
    </MetaLine>
  );
}
