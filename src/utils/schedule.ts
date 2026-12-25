import { MediaItem, ScheduleEvent } from '../types';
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
    (m) => m.tmdbId === tmdb.tmdbId && (isMovieFormat(m.format) ? 'movie' : 'tv') === tmdb.mediaType
  );
}

/** The dates of Sonarr and Radarr, plus those of every library title they do not cover. */
export function mergeSchedule(calendar: ScheduleEvent[], items: MediaItem[]): ScheduleEvent[] {
  const covered = new Set<MediaItem>();
  const known = calendar.flatMap((event) => {
    const item = findScheduleMediaItem(items, event.mediaId);
    if (item) {
      covered.add(item);
      return { ...event, category: item.category };
    }
    // A series that is only known to Sonarr is not in the library
    return event.monitored ? event : [];
  });
  const others = items
    .filter((item) => !covered.has(item))
    .flatMap((item) =>
      (item.upcoming ?? []).map(({ label, airDate }) => ({
        id: `${item.id}-${label}`,
        mediaId: item.id,
        title: item.title,
        category: item.category,
        subtitle: label,
        source: 'library',
        airDate,
        poster: item.poster,
        monitored: false,
      }))
    );
  return [...known, ...others].sort((a, b) => Date.parse(a.airDate) - Date.parse(b.airDate));
}
