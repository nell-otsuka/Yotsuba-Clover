import type { JellyfinItemDto } from './jellyfinClient.js';

/** Bytes of all episodes: the first file of each, as the title page counts it. */
export function sumBytes(episodes: JellyfinItemDto[]): number {
  return episodes.reduce((sum, episode) => sum + (episode.MediaSources?.[0]?.Size || 0), 0);
}

export function toGB(bytes: number): number | undefined {
  return bytes > 0 ? Number((bytes / 1024 ** 3).toFixed(1)) : undefined;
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
