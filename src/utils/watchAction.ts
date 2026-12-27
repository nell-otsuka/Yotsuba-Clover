import type { MediaItem } from '../types';
import { describeEpisodeDownload, listSeasonDownloads } from './downloads';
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

/** The very next episode, when it is out but not installed. A running rewatch waits for nothing. */
export function findWaiting(item: MediaItem): MediaItem['nextMissing'] {
  const goesOn = item.rewatch || item.resumeMinutes || item.resumeEpisode !== undefined;
  return goesOn ? undefined : item.nextMissing;
}

/** Whether something installed is left to watch, so it can be offered to play right away. */
export function canWatch(item: MediaItem): boolean {
  return item.libraryStatus === 'ready' && !isSeen(item) && !findWaiting(item);
}

/** "12m left", or nothing when it was not started or its length is unknown. */
export function formatTimeLeft(item: MediaItem): string {
  if (!item.resumeMinutes || !item.resumeRuntimeMin) return '';
  return `${formatDurationMinutes(Math.max(1, item.resumeRuntimeMin - item.resumeMinutes))} left`;
}

/** What the watch button of a title says, the same in every view. */
export function formatWatchLabel(item: MediaItem): string {
  const waiting = findWaiting(item);
  if (waiting) {
    const running = listSeasonDownloads(item.downloads, waiting.season);
    // The button has no room for more than a word
    const state = describeEpisodeDownload(running, waiting.episode)?.replace(/ \d+%$/, '');
    return `${formatEpisodeName(item, waiting.episode, waiting.season)} ${state ?? 'Not Installed'}`;
  }
  if (isSeen(item)) return 'Rewatch';
  const episode = item.resumeEpisode
    ? formatEpisodeName(item, item.resumeEpisode, item.resumeSeason)
    : '';
  if (item.resumeMinutes) return ['Resume', episode].filter(Boolean).join(' ');
  return `Watch ${episode || 'Now'}`;
}
