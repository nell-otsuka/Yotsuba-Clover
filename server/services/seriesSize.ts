import { toGB } from '../utils/bytes.js';
import type { JellyfinItemDto } from './jellyfinClient.js';

/** The size of episodes or a movie: the first file of each, as the title page counts it. */
export function sumGB(items: JellyfinItemDto[]): number | undefined {
  const bytes = items.reduce((sum, item) => sum + (item.MediaSources?.[0]?.Size || 0), 0);
  return bytes > 0 ? toGB(bytes, 1) : undefined;
}

export function groupBySeries(episodes: JellyfinItemDto[]): Map<string, JellyfinItemDto[]> {
  const groups = new Map<string, JellyfinItemDto[]>();
  for (const episode of episodes) {
    if (!episode.SeriesId) continue;
    const group = groups.get(episode.SeriesId);
    if (group) group.push(episode);
    else groups.set(episode.SeriesId, [episode]);
  }
  return groups;
}
