import { MediaItem } from '../types';
import { isMovieFormat } from './format';
import { parseTmdbItemId } from './routes';

/** Matches a schedule event mediaId against library items, including Jellyfin-installed items. */
export function findScheduleMediaItem(
  allItems: MediaItem[],
  mediaId: string
): MediaItem | undefined {
  const exact = allItems.find((m) => m.id === mediaId);
  if (exact) return exact;
  const tmdb = parseTmdbItemId(mediaId);
  if (!tmdb) return undefined;
  return allItems.find(
    (m) =>
      m.tmdbId === tmdb.tmdbId &&
      (isMovieFormat(m.format) ? 'movie' : 'tv') === tmdb.mediaType
  );
}
