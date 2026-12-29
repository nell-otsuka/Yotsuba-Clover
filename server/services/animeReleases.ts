import type { AnimeFacts } from '../store/animeFactsStore.js';
import { pickUpcoming } from '../utils/upcoming.js';

/** What an entry releases, the way every title in the library says it. */
export interface CardRelease {
  /** `E5`, or `E5-7` for episodes that air together. */
  label: string;
  /** With the time when AniList knows it, otherwise only the day. */
  airDate: string;
  isInstalled?: true;
}

/** From today on, by AniList. Nothing while it has no day. */
export function listReleases(
  { airings = [], startDate }: Pick<AnimeFacts, 'airings' | 'startDate'>,
  isInstalled: (episode: number) => boolean = () => false,
  nowMs = Date.now()
): CardRelease[] {
  const today = new Date(nowMs).toISOString().slice(0, 10);
  const times = new Map<string, number[]>();
  for (const { episode, at } of airings) times.set(at, [...(times.get(at) ?? []), episode]);
  // Only a full day can be on the schedule, and only while there is no time
  if (times.size === 0 && startDate.length === 10) times.set(startDate, [1]);
  const releases = [...times]
    .filter(([airDate]) => airDate >= today)
    .map(([airDate, episodes]): CardRelease => {
      const [first, last] = [Math.min(...episodes), Math.max(...episodes)];
      return {
        label: last > first ? `E${first}-${last}` : `E${first}`,
        airDate,
        ...(episodes.every(isInstalled) ? { isInstalled: true } : {}),
      };
    });
  return pickUpcoming(releases, nowMs);
}
