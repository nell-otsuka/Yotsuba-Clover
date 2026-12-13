import { JellyfinItemDto } from './jellyfinClient.js';

/** Bytes of one episode: its first file, as the title page counts it. */
export function episodeBytes(episode: JellyfinItemDto): number {
  return episode.MediaSources?.[0]?.Size || 0;
}

export function toGB(bytes: number): number | undefined {
  return bytes > 0 ? Number((bytes / 1024 ** 3).toFixed(1)) : undefined;
}

/** Size on disk of each series, by series id. */
export function sumSeriesBytes(episodes: JellyfinItemDto[]): Map<string, number> {
  const sizes = new Map<string, number>();
  for (const episode of episodes) {
    if (!episode.SeriesId) continue;
    sizes.set(episode.SeriesId, (sizes.get(episode.SeriesId) || 0) + episodeBytes(episode));
  }
  return sizes;
}
