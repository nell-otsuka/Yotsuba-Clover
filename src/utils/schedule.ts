import type { MediaItem, ScheduleEvent } from '../types';
import { hasSeveralSeasons, mediaTypeOf, shownNumber } from './format';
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
    (m) => m.tmdbId === tmdb.tmdbId && mediaTypeOf(m.format) === tmdb.mediaType
  );
}

/** Names the episode like everywhere else, so without the season when there is only one. */
function fitSubtitle(subtitle: string, item: MediaItem): string {
  // Release dates saved by an older version still say "S2·E1 - Name"
  const plain = subtitle.replace(/^S(\d+)·E(\d+)(?: -)?/, 'S$1 E$2');
  if (item.joined) {
    return plain.replace(/^S(\d+) E(\d+)/, (code, season, number) =>
      item.joined?.[season] ? `E${shownNumber(item, Number(number), season)}` : code
    );
  }
  return hasSeveralSeasons(item, 1) ? plain : plain.replace(/^S1 (?=E\d)/, '');
}

/**
 * Splits "S2 E1 Name" into the episode as everyone reads it and its name, which look different next
 * to each other. `isTight` is for where the whole word does not fit.
 */
export function splitSubtitle(subtitle: string, isTight = false): { code: string; name: string } {
  const [, season = '', number, name = subtitle] =
    /^(S\d+ )?E(\d+) ?(.*)$/.exec(subtitle) ?? [];
  if (season === 'S0 ') return { code: `Special ${number}`, name };
  const code = number ? `${season}${isTight ? 'Ep' : 'Episode'} ${number}` : '';
  return { code, name };
}

/** The dates of Sonarr and Radarr, plus those of every library title they do not cover. */
export function mergeSchedule(calendar: ScheduleEvent[], items: MediaItem[]): ScheduleEvent[] {
  const covered = new Set<MediaItem>();
  const known = calendar.flatMap((event) => {
    const item = findScheduleMediaItem(items, event.mediaId);
    if (item) {
      covered.add(item);
      return {
        ...event,
        category: item.category,
        title: item.title,
        poster: item.poster || event.poster,
        subtitle: fitSubtitle(event.subtitle, item),
      };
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
        subtitle: fitSubtitle(label, item),
        source: 'library',
        airDate,
        poster: item.poster,
        monitored: false,
      }))
    );
  return [...known, ...others].sort((a, b) => Date.parse(a.airDate) - Date.parse(b.airDate));
}
