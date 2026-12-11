import { MediaFormat, MediaItem } from '../types';

export function isMovieFormat(format: MediaFormat): boolean {
  return format === 'movie' || format === 'anime-movie';
}

export function formatTime(totalSec: number): string {
  const s = Math.max(0, Math.floor(totalSec));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

/**
 * Episodes air at a moment, so they use the viewer's time zone. Movies only have a release day,
 * which is stored as midnight UTC and must not move to the day before.
 */
export function formatAirDate(event: { source: string; airDate: string }, timeZone?: string): string {
  return new Date(event.airDate).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: event.source === 'radarr' ? 'UTC' : timeZone,
  });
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
      return 'Feature Film';
    default:
      return 'TV Series';
  }
}

export function formatEpisodeCode(
  epNumber: number,
  seasonNumber = 1,
  isMultiSeason = false
): string {
  return isMultiSeason ? `S${seasonNumber}·E${epNumber}` : `EP ${epNumber}`;
}

export function formatResumeCta(item: MediaItem, isMultiSeason: boolean): string {
  if (item.resumeEpisode) {
    return isMultiSeason
      ? `Resume S${item.resumeSeason || 1}·E${item.resumeEpisode}`
      : `Resume Episode ${item.resumeEpisode}`;
  }
  if (item.resumeMinutes) {
    return `Resume (${item.resumeMinutes}m)`;
  }
  return 'Watch Now';
}
