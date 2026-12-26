import { MediaItem } from '../types';
import { formatDurationMinutes, formatEpisodeName } from './format';

/** Whether everything installed was seen, so watching it means watching it again. */
export function isSeen(item: MediaItem): boolean {
  return (
    Boolean(item.watched) &&
    !item.rewatch &&
    !item.resumeMinutes &&
    item.resumeEpisode === undefined
  );
}

/** "12m left", or nothing when it was not started or its length is unknown. */
export function formatTimeLeft(item: MediaItem): string {
  if (!item.resumeMinutes || !item.resumeRuntimeMin) return '';
  return `${formatDurationMinutes(Math.max(1, item.resumeRuntimeMin - item.resumeMinutes))} left`;
}

/** What the watch button of a title says, the same in every view. */
export function formatWatchLabel(item: MediaItem): string {
  if (isSeen(item)) return 'Rewatch';
  const episode = item.resumeEpisode
    ? formatEpisodeName(item, item.resumeEpisode, item.resumeSeason)
    : '';
  if (item.resumeMinutes) return ['Resume', episode].filter(Boolean).join(' ');
  return `Watch ${episode || 'Now'}`;
}
