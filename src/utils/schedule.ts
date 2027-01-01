import type { DownloadTitle, MediaItem, ScheduleEvent } from '../types';
import { parseCardId } from './cards';
import { hasSeveralSeasons, isExtraSpecial, mediaTypeOf, shownNumber } from './format';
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

function formatOf({ source, category }: ScheduleEvent): MediaItem['format'] {
  if (source === 'radarr') return category === 'anime' ? 'anime-movie' : 'movie';
  return source === 'anilist' || category === 'anime' ? 'anime-series' : 'tv';
}

/** The title of a release, to download it. It does not have to be in the library. */
export function titleOfEvent(event: ScheduleEvent, item: MediaItem | undefined): DownloadTitle {
  if (item) return item;
  const { mediaId, tmdbId = 0, title, poster } = event;
  return { tmdbId, entryId: parseCardId(mediaId) ?? undefined, format: formatOf(event), title, poster };
}

/** Names the episode like everywhere else, so without the season when there is only one. */
function fitSubtitle(subtitle: string, item: MediaItem): string {
  // Release dates saved by an older version still say "S2·E1 - Name"
  const plain = subtitle.replace(/^S(\d+)·E(\d+)(?: -)?/, 'S$1 E$2');
  if (item.joined) {
    return plain.replace(/^S(\d+) E(\d+)/, (code, s, number) => {
      const season = Number(s);
      const ep = Number(number);
      return item.joined?.[season] && !isExtraSpecial(item, season, ep)
        ? `E${shownNumber(item, ep, season)}`
        : code;
    });
  }
  return hasSeveralSeasons(item, 1) ? plain : plain.replace(/^S1 (?=E\d)/, '');
}

/**
 * Splits "S2 E1 Name" into the episode as everyone reads it and its name, which look different next
 * to each other. `isTight` is for where the whole word does not fit.
 */
export function splitSubtitle(subtitle: string, isTight = false): { code: string; name: string } {
  const [, season = '', number, name = subtitle] =
    /^(S\d+ )?E(\d+(?:-\d+)?) ?(.*)$/.exec(subtitle) ?? [];
  if (season === 'S0 ') return { code: `Special ${number}`, name };
  const word = `${isTight ? 'Ep' : 'Episode'}${number?.includes('-') ? 's' : ''}`;
  const code = number ? `${season}${word} ${number}` : '';
  return { code, name };
}

/** An anime has dates of Sonarr and of AniList. Those of Sonarr only count for a TV show. */
function hasOtherDates(event: ScheduleEvent, items: MediaItem[]): boolean {
  const isFromAniList = event.source === 'anilist';
  if (!isFromAniList && !event.isLinked) return false;
  const isTvShow = items.some((item) => item.format === 'tv' && item.tmdbId === event.tmdbId);
  if (!isFromAniList) return !isTvShow;
  // A card in the library brings its own, and knows what is installed
  const isOwn = (item: MediaItem) =>
    item.id === event.mediaId || item.partsUpcoming?.some(({ entryId }) => `al-${entryId}` === event.mediaId);
  return isTvShow || items.some(isOwn);
}

/** The dates of Sonarr and Radarr, plus those of every library title they do not cover. */
export function mergeSchedule(calendar: ScheduleEvent[], items: MediaItem[]): ScheduleEvent[] {
  const covered = new Set<MediaItem>();
  const known = calendar.flatMap((event) => {
    if (hasOtherDates(event, items)) return [];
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
      (item.upcoming ?? []).map(({ label, airDate, isInstalled }) => ({
        id: `${item.id}-${label}`,
        mediaId: item.id,
        title: item.title,
        category: item.category,
        subtitle: fitSubtitle(label, item),
        source: 'library',
        airDate,
        poster: item.poster,
        monitored: false,
        isInstalled,
      }))
    );
  const parts = items.flatMap((item) =>
    (item.partsUpcoming ?? []).map(({ entryId, label, airDate, title, poster }) => ({
      id: `al-${entryId}-${label}`,
      mediaId: `al-${entryId}`,
      tmdbId: item.tmdbId,
      title,
      category: item.category,
      subtitle: label,
      source: 'anilist',
      airDate,
      poster,
      monitored: false,
    }))
  );
  return [...known, ...others, ...parts].sort((a, b) => Date.parse(a.airDate) - Date.parse(b.airDate));
}
