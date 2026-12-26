import { Clock } from 'lucide-react';
import { MediaItem } from '../../types';
import {
  formatDurationMinutes,
  formatReleaseDate,
  isMovieFormat,
} from '../../utils/format';
import { MetaLine } from './MetaLine';
import { RatingLabel } from './RatingLabel';

interface MediaMetaBarProps {
  item: MediaItem;
  className?: string;
  /** Says when the title is watched again. */
  showRewatch?: boolean;
}

/** The facts of a whole title, also about what is not installed. */
export function MediaMetaBar({ item, className = '', showRewatch = false }: MediaMetaBarProps) {
  const dateLabel = formatReleaseDate(item.releaseDate, item.year);
  const isMovie = isMovieFormat(item.format);
  const seasons = isMovie ? 0 : (item.seasonsCount ?? 0);
  const episodes = isMovie ? 0 : (item.episodesCount ?? 0);

  return (
    <MetaLine className={`text-xs text-zinc-400 ${className}`}>
      {dateLabel && <span className="text-zinc-200">{dateLabel}</span>}
      {/* Every episode shows its own length */}
      {isMovie && item.runtimeMin > 0 && (
        <span className="inline-flex items-center gap-1 text-zinc-300">
          <Clock className="h-3.5 w-3.5 text-zinc-500" />
          {formatDurationMinutes(item.runtimeMin)}
        </span>
      )}
      {seasons > 1 && <span className="text-zinc-300">{seasons} Seasons</span>}
      {episodes > 0 && (
        <span className="text-zinc-300">
          {episodes} {episodes === 1 ? 'Episode' : 'Episodes'}
        </span>
      )}
      {item.rating > 0 && (
        <RatingLabel
          rating={item.rating}
          votes={item.ratingVotes}
          showSource
          className="font-semibold text-white"
        />
      )}
      {showRewatch && item.rewatch && <span className="text-zinc-300">Rewatching</span>}
    </MetaLine>
  );
}
