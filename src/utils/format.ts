import { MediaItem } from '../types';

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

export function clampDownloadPct(progress?: number): number {
  return Math.min(99, Math.max(0, Math.floor(progress || 0)));
}
