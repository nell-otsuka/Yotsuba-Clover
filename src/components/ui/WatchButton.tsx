import { Play, RotateCcw } from 'lucide-react';
import { MediaItem } from '../../types';
import { formatTimeLeft, formatWatchLabel, isSeen } from '../../utils/watchAction';
import { CARD_BUTTON_CLASS } from './CardCover';
import { PRIMARY_BUTTON_CLASS } from './buttonClasses';

interface WatchButtonProps {
  item: MediaItem;
  onWatch: (item: MediaItem) => void;
}

/** The main button of a title that can be watched. */
export function WatchButton({ item, onWatch }: WatchButtonProps) {
  const timeLeft = formatTimeLeft(item);
  const Icon = isSeen(item) ? RotateCcw : Play;
  return (
    <button
      type="button"
      onClick={() => onWatch(item)}
      className={`${PRIMARY_BUTTON_CLASS} max-sm:min-w-0 max-sm:flex-1`}
    >
      <Icon className={`h-4 w-4 shrink-0 ${isSeen(item) ? '' : 'fill-current'}`} />
      <span className="truncate">
        {formatWatchLabel(item)}
        {/* The name of an episode needs the room on phones */}
        {timeLeft && (
          <span className={`font-medium opacity-75 ${item.resumeEpisode ? 'max-sm:hidden' : ''}`}>
            {' '}
            <span className="ml-1">{timeLeft}</span>
          </span>
        )}
      </span>
    </button>
  );
}

/** The same on a card, with its name as a tooltip. */
export function CardWatchButton({ item, onWatch }: WatchButtonProps) {
  const label = formatWatchLabel(item);
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onWatch(item);
      }}
      aria-label={label}
      title={label}
      className={`bg-accent text-accent-fg ${CARD_BUTTON_CLASS}`}
    >
      {isSeen(item) ? (
        <RotateCcw className="h-5 w-5" />
      ) : (
        <Play className="ml-0.5 h-5 w-5 fill-current" />
      )}
    </button>
  );
}
