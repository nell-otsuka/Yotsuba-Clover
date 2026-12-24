import { MediaFormat, MediaItem } from '../types';

export function isMovieFormat(format: MediaFormat): boolean {
  return format === 'movie' || format === 'anime-movie';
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

/**
 * Episodes air at a moment, so they use the viewer's time zone. Movies only have a release day,
 * which is stored as midnight UTC and must not move to the day before.
 */
export function formatAirDate(
  event: { source: string; airDate: string },
  timeZone?: string
): string {
  const date = new Date(event.airDate);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: event.source === 'radarr' ? 'UTC' : timeZone,
  });
}

/** The clock time an episode airs. Movies only have a day. */
export function formatAirTime(event: { source: string; airDate: string }): string {
  const date = new Date(event.airDate);
  if (Number.isNaN(date.getTime()) || event.source === 'radarr') return '';
  return date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
}

export function getAirDay(event: { source: string; airDate: string }, now = new Date()) {
  const date = new Date(event.airDate);
  if (Number.isNaN(date.getTime())) return null;
  const timeZone = event.source === 'radarr' ? 'UTC' : undefined;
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

export function formatHeroBadge(format: MediaItem['format']): string {
  switch (format) {
    case 'anime-movie':
      return 'ANIME MOVIE';
    case 'anime-series':
      return 'ANIME SERIES';
    case 'movie':
      return 'MOVIE';
    default:
      return 'TV SERIES';
  }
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

/** Whether a title needs its season beside an episode number. */
export function hasSeveralSeasons(item: MediaItem): boolean {
  return (item.seasonsCount ?? 1) > 1 || (item.resumeSeason ?? 1) !== 1;
}

/** The size of the whole series in a few words: seasons, or episodes when there is only one. */
export function formatSeriesLength(item: Pick<MediaItem, 'seasonsCount' | 'episodesCount'>): string {
  const { seasonsCount = 0, episodesCount = 0 } = item;
  if (seasonsCount > 1) return `${seasonsCount} Seasons`;
  if (episodesCount > 0) return episodesCount === 1 ? '1 Episode' : `${episodesCount} Episodes`;
  return '';
}

export function formatEpisodeCode(
  epNumber: number,
  seasonNumber = 1,
  isMultiSeason = false
): string {
  return isMultiSeason ? `S${seasonNumber}·E${epNumber}` : `EP ${epNumber}`;
}

export function formatResumeCta(item: MediaItem, isMultiSeason: boolean): string {
  const time = item.resumeMinutes ? ` (${formatDurationMinutes(item.resumeMinutes)})` : '';
  if (item.resumeEpisode) {
    const episode = isMultiSeason
      ? `S${item.resumeSeason ?? 1}·E${item.resumeEpisode}`
      : `Episode ${item.resumeEpisode}`;
    return `${time ? 'Resume' : 'Watch'} ${episode}${time}`;
  }
  return time ? `Resume${time}` : 'Watch Now';
}
