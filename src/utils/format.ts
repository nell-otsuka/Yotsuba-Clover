import type { EpisodeItem, MediaFormat, MediaItem } from '../types';

export function isMovieFormat(format: MediaFormat): boolean {
  return format === 'movie' || format === 'anime-movie';
}

/** How TMDB calls it. */
export function mediaTypeOf(format: MediaFormat): 'movie' | 'tv' {
  return isMovieFormat(format) ? 'movie' : 'tv';
}

export function formatDurationMinutes(minutes?: number | null): string {
  if (!minutes || !Number.isFinite(minutes) || minutes <= 0) return '';
  const total = Math.round(minutes);
  if (total <= 0) return '';
  if (total < 60) return `${total}m`;
  if (total < 1440) {
    const hours = Math.floor(total / 60);
    const remMin = total % 60;
    return remMin > 0 ? `${hours}h ${remMin}m` : `${hours}h`;
  }
  const days = Math.floor(total / 1440);
  const remHours = Math.floor((total % 1440) / 60);
  return remHours > 0 ? `${days}d ${remHours}h` : `${days}d`;
}

export function formatTime(totalSec: number): string {
  if (!Number.isFinite(totalSec)) return '00:00';
  const s = Math.max(0, Math.floor(totalSec));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

/** Local calendar date formatted as YYYY-MM-DD so date-only air dates never shift by UTC offset. */
export function localTodayIso(now = new Date()): string {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Format an ISO release date (YYYY-MM-DD) as a readable full date (e.g., "Dec 15, 2026").
 * Falls back to the year when only a year is known. Uses UTC so date-only strings never shift.
 */
export function formatReleaseDate(releaseDate?: string, fallbackYear?: string): string {
  const raw = (releaseDate || '').trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(raw);
  if (!match) return (fallbackYear || '').trim();
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  if (Number.isNaN(date.getTime())) return (fallbackYear || '').trim();
  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

type AirDateEvent = { source: string; airDate: string };

/** Radarr writes a time that means nothing. What has only a day is the same one everywhere. */
function isDayOnly(event: AirDateEvent): boolean {
  return event.source === 'radarr' || !event.airDate.includes('T');
}

/** Whether the clock time of an episode is over. */
export function hasAired(event: AirDateEvent, now = new Date()): boolean {
  return !isDayOnly(event) && Date.parse(event.airDate) <= now.getTime();
}

export function formatCountdown(event: AirDateEvent, now = new Date()): string {
  const airMs = Date.parse(event.airDate);
  if (Number.isNaN(airMs)) return 'Soon';
  if (isDayOnly(event)) {
    const days = Math.round((airMs - Date.parse(localTodayIso(now))) / DAY_MS);
    if (days <= 0) return 'Today';
    return days === 1 ? 'Tomorrow' : formatDaysAhead(days);
  }
  const hours = Math.round((airMs - now.getTime()) / HOUR_MS);
  if (hasAired(event, now)) return 'Aired';
  if (hours < 24) return `In ${Math.max(1, hours)}h`;
  const days = Math.floor(hours / 24);
  if (days >= 7) {
    // By the calendar, like everything that only has a day
    const today = Date.parse(localTodayIso(now));
    return formatDaysAhead(
      Math.round((Date.parse(localTodayIso(new Date(airMs))) - today) / DAY_MS)
    );
  }
  return hours % 24 > 0 ? `In ${days}d ${hours % 24}h` : `In ${days}d`;
}

function formatDaysAhead(days: number): string {
  return days < 60 ? `In ${days} days` : `In ${Math.round(days / 30.4)} months`;
}

/**
 * Episodes air at a moment, so they use the viewer's time zone. Movies only have a release day,
 * which is stored as midnight UTC and must not move to the day before.
 */
export function formatAirDate(event: AirDateEvent, timeZone?: string): string {
  const date = new Date(event.airDate);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: isDayOnly(event) ? 'UTC' : timeZone,
  });
}

/** The clock time an episode airs. Movies only have a day. */
export function formatAirTime(event: AirDateEvent): string {
  const date = new Date(event.airDate);
  if (Number.isNaN(date.getTime()) || isDayOnly(event)) return '';
  return date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
}

export function getAirDay(event: AirDateEvent, now = new Date()) {
  const date = new Date(event.airDate);
  if (Number.isNaN(date.getTime())) return null;
  const timeZone = isDayOnly(event) ? 'UTC' : undefined;
  const part = (options: Intl.DateTimeFormatOptions) =>
    date.toLocaleDateString('en-US', { ...options, timeZone });
  return {
    weekday: part({ weekday: 'short' }),
    date: part({ day: 'numeric' }),
    month: part({ month: 'short' }),
    isToday:
      part({ dateStyle: 'short' }) === now.toLocaleDateString('en-US', { dateStyle: 'short' }),
  };
}

export function formatReadableType(format: MediaItem['format']): string {
  switch (format) {
    case 'anime-movie':
      return 'Anime Movie';
    case 'anime-series':
      return 'Anime Series';
    case 'movie':
      return 'Movie';
    default:
      return 'TV Series';
  }
}

export function formatSeason(season: number): string {
  return season === 0 ? 'Specials' : `Season ${season}`;
}

type JoinedOf = Pick<MediaItem, 'joined'>;

/** The season an episode is shown in. Seasons that are one run are all in the first. */
export function shownSeason({ joined }: JoinedOf, season: number, number?: number): number {
  const isExtra = number !== undefined && isExtraSpecial({ joined }, season, number);
  return joined?.[season] && !isExtra ? 1 : season;
}

/** A special that is not counted. An AniList entry can be made of specials that are. */
export function isExtraSpecial({ joined }: JoinedOf, season: number, number: number): boolean {
  return season === 0 && joined?.[0]?.numbers?.[number] === undefined;
}

/** True when season 0 holds standalone specials rather than an AniList entry's episodes. */
export function isSpecialSeason({ joined }: JoinedOf, season: number): boolean {
  return season === 0 && !joined?.[0];
}

/** The number an episode is shown with, which goes on through seasons that are one run. */
export function shownNumber({ joined }: JoinedOf, epNumber: number, season = 1): number {
  const run = joined?.[season];
  if (isExtraSpecial({ joined }, season, epNumber)) return epNumber;
  return run?.numbers?.[epNumber] ?? epNumber + (run?.from ?? 1) - 1;
}

/** The name of an episode. One without a name is called by its number. */
export function episodeTitle(item: JoinedOf, { title, number, season, place, displaySeason }: EpisodeItem): string {
  if (place !== undefined && displaySeason === undefined) {
    return title === `Episode ${number}` ? `Episode ${place}` : title;
  }
  return title === `Episode ${number}` ? `Episode ${shownNumber(item, number, season)}` : title;
}

/** Whether an episode of this title needs its season beside its number. */
export function hasSeveralSeasons(
  item: SeasonsOf,
  season = item.resumeSeason ?? 1,
  number?: number
): boolean {
  if (item.joined?.[season] && (number === undefined || !isExtraSpecial(item, season, number))) {
    return false;
  }
  return (item.seasonsCount ?? 1) > 1 || season !== 1;
}

type SeasonsOf = Pick<MediaItem, 'seasonsCount' | 'resumeSeason' | 'joined'>;

/** Only where the whole word does not fit: "Ep 3", "S2 Ep 3" or "Special 3". */
export function formatEpisodeCode(item: SeasonsOf, epNumber: number, season = 1): string {
  return formatEpisodeName(item, epNumber, season).replace('Episode', 'Ep');
}

/** "Episode 3", "S2 Episode 3" or "Special 3". */
export function formatEpisodeName(item: SeasonsOf, epNumber: number, season = 1): string {
  if (isExtraSpecial(item, season, epNumber)) return `Special ${epNumber}`;
  const name = `Episode ${shownNumber(item, epNumber, season)}`;
  return hasSeveralSeasons(item, season) ? `S${season} ${name}` : name;
}

/** "Episode 5.5" / "Ep 5.5" / "Recap" for in-season recaps, else standard episode naming. */
export function formatEpisodeLabel(
  item: SeasonsOf,
  ep: Pick<EpisodeItem, 'season' | 'number' | 'specialKind' | 'displaySeason' | 'afterEpisode' | 'place'>,
  compact = false
): string {
  if (ep.place !== undefined && ep.displaySeason === undefined) {
    return `${compact ? 'Ep' : 'Episode'} ${ep.place}`;
  }
  if (ep.displaySeason !== undefined && ep.specialKind === 'recap') {
    const season = ep.displaySeason;
    const prefix = hasSeveralSeasons(item, season) ? `S${season} ` : '';
    if (ep.afterEpisode && ep.afterEpisode > 0) {
      const word = compact ? 'Ep' : 'Episode';
      return `${prefix}${word} ${shownNumber(item, ep.afterEpisode, season)}.5`;
    }
    return `${prefix}Recap`;
  }
  return (compact ? formatEpisodeCode : formatEpisodeName)(item, ep.number, ep.season ?? 1);
}

/** Whether someone typed this episode, as "S2 Episode 7", "s2 ep 7" or "S2E7". */
export function isEpisodeQuery(query: string, epNumber: number, season = 1): boolean {
  const typed = query
    .toLowerCase()
    .replace(/\s/g, '')
    .replace(/ep(isode)?/, 'e');
  return [`s${season}e${epNumber}`, `e${epNumber}`].some((name) => name.startsWith(typed));
}

/** Spreads cards over rows as evenly as possible. Returns how many share the row, for each card. */
export function fillRows(count: number, perRow: number): number[] {
  const rows = Math.ceil(count / perRow);
  const sizes = Array.from({ length: rows }, (_, row) =>
    Math.floor((count + rows - 1 - row) / rows)
  );
  return sizes.flatMap((size) => Array<number>(size).fill(size));
}

export const IMAGE_RETRY_DELAYS_MS = [3000, 6000, 12000];

export function buildRetryImageUrl(src: string, attempt: number): string {
  if (attempt <= 0) return src;
  const sep = src.includes('?') ? '&' : '?';
  return `${src}${sep}r=${attempt}`;
}

export function canRetryImageUrl(src: string): boolean {
  return src.startsWith('/api/library/image/');
}
