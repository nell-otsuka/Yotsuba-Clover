import { Download, Play, RotateCcw } from 'lucide-react';
import { useFeatures } from '../../hooks/useFeatures';
import { MediaItem } from '../../types';
import { formatEpisodeCode } from '../../utils/format';
import {
  findEpisodeToPick,
  formatTimeLeft,
  formatWatchLabel,
  isSeen,
} from '../../utils/watchAction';
import { CARD_BUTTON_CLASS } from './CardCover';
import { PRIMARY_BUTTON_CLASS } from './buttonClasses';

interface WatchButtonProps {
  item: MediaItem;
  onWatch: (item: MediaItem) => void;
}

/** What the button does right now: watch, watch again, or get the next episode. */
function useWatchAction(item: MediaItem) {
  const toPick = findEpisodeToPick(item, useFeatures());
  if (toPick) {
    const code = formatEpisodeCode(item, toPick.episode, toPick.season);
    return { Icon: Download, isPlay: false, label: 'Pick Release', detail: code };
  }
  const isAgain = isSeen(item);
  return {
    Icon: isAgain ? RotateCcw : Play,
    isPlay: !isAgain,
    label: formatWatchLabel(item),
    detail: formatTimeLeft(item),
  };
}

/** The main button of a title that can be watched. */
export function WatchButton({ item, onWatch }: WatchButtonProps) {
  const { Icon, isPlay, label, detail } = useWatchAction(item);
  return (
    <button
      type="button"
      onClick={() => onWatch(item)}
      className={`${PRIMARY_BUTTON_CLASS} max-sm:min-w-0 max-sm:flex-1`}
    >
      <Icon className={`h-4 w-4 shrink-0 ${isPlay ? 'fill-current' : ''}`} />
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

/** The same on a card, with its name as a tooltip. */
export function CardWatchButton({ item, onWatch }: WatchButtonProps) {
  const { Icon, isPlay, label, detail } = useWatchAction(item);
  const name = isPlay ? label : [label, detail].filter(Boolean).join(' ');
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onWatch(item);
      }}
      aria-label={name}
      title={name}
      className={`bg-accent text-accent-fg ${CARD_BUTTON_CLASS}`}
    >
      <Icon className={`h-5 w-5 ${isPlay ? 'ml-0.5 fill-current' : ''}`} />
    </button>
  );
}
