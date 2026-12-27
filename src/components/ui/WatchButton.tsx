import { Play, RotateCcw } from 'lucide-react';
import type { MediaItem } from '../../types';
import { findWaiting, formatTimeLeft, formatWatchLabel, isSeen } from '../../utils/watchAction';
import { CARD_BUTTON_CLASS, PlayIcon } from './CardCover';
import { IDLE_BUTTON_CLASS, PRIMARY_BUTTON_CLASS } from './buttonClasses';

interface WatchButtonProps {
  item: MediaItem;
  onWatch: (item: MediaItem) => void;
}

/** The main button of a title. It only ever watches, and rests while the next episode is missing. */
export function WatchButton({ item, onWatch }: WatchButtonProps) {
  const label = formatWatchLabel(item);
  if (findWaiting(item)) {
    return (
      <button
        type="button"
        disabled
        className={`${IDLE_BUTTON_CLASS} max-sm:min-w-0 max-sm:flex-1`}
      >
        <span className="truncate">{label}</span>
      </button>
    );
  }
  const isAgain = isSeen(item);
  const Icon = isAgain ? RotateCcw : Play;
  const detail = formatTimeLeft(item);
  return (
    <button
      type="button"
      onClick={() => onWatch(item)}
      className={`${PRIMARY_BUTTON_CLASS} max-sm:min-w-0 max-sm:flex-1`}
    >
      <Icon className={`h-4 w-4 shrink-0 ${isAgain ? '' : 'fill-current'}`} />
      <span className="truncate">
        {label}
        {/* The name of an episode needs the room on phones */}
        {detail && (
          <span className={`font-medium opacity-75 ${item.resumeEpisode ? 'max-sm:hidden' : ''}`}>
            {' '}
            <span className="ml-1">{detail}</span>
          </span>
        )}
      </span>
    </button>
  );
}

/** The play button on a card, for a title that `canWatch`. */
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
      <PlayIcon />
    </button>
  );
}
