import type { DiscoverStatusFilter, ListStatusFilter } from '../api/arrApi';
import type { MediaItem } from '../types';
import { isMovieFormat, localTodayIso } from './format';
import type { SeasonFilter } from './releaseSeasons';
import { matchesSeasonFilter } from './releaseSeasons';

/** The filters every list of titles has. */
export interface MediaFilters {
  genre: string;
  season: SeasonFilter;
  release: DiscoverStatusFilter;
  /** The status on AniList. */
  list: ListStatusFilter;
}

export const NO_FILTERS: MediaFilters = {
  genre: 'All',
  season: 'all',
  release: 'all',
  list: 'all',
};

const FINISHED_STATUSES = new Set([
  'finished',
  'completed',
  'released',
  'ended',
  'canceled',
  'cancelled',
]);

export interface ReleaseDateInfo {
  raw: string;
  date: string;
  hasIsoDate: boolean;
  isFuture: boolean;
}

export function parseReleaseDateInfo(
  item: Pick<MediaItem, 'releaseStatus' | 'releaseDate'>,
  todayIso: string
): ReleaseDateInfo {
  const raw = (item.releaseStatus || '').trim().toLowerCase();
  const date = (item.releaseDate || '').trim().slice(0, 10);
  const hasIsoDate = /^\d{4}-\d{2}-\d{2}$/.test(date);
  return { raw, date, hasIsoDate, isFuture: hasIsoDate && date > todayIso };
}

function shiftIsoDays(isoDate: string, deltaDays: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return dt.toISOString().slice(0, 10);
}

function normalizeGenreToken(value: string): string {
  const lower = value.trim().toLowerCase();
  return lower === 'science fiction' ? 'sci-fi' : lower;
}

function matchesUpcoming(info: ReleaseDateInfo): boolean {
  return (
    info.isFuture ||
    info.raw === 'upcoming' ||
    /planned|production|rumored|unreleased/.test(info.raw)
  );
}

function matchesReleasing(item: MediaItem, info: ReleaseDateInfo, todayIso: string): boolean {
  if (info.isFuture) return false;
  if (isMovieFormat(item.format)) {
    return info.hasIsoDate && info.date >= shiftIsoDays(todayIso, -45) && info.date <= todayIso;
  }
  return info.raw === 'releasing' || info.raw === 'airing' || /returning|continuing/.test(info.raw);
}

function matchesStatusFilter(
  item: MediaItem,
  status: DiscoverStatusFilter,
  todayIso: string
): boolean {
  if (status === 'all') return true;
  const info = parseReleaseDateInfo(item, todayIso);
  if (status === 'upcoming') return matchesUpcoming(info);
  if (status === 'releasing') return matchesReleasing(item, info, todayIso);
  return !info.isFuture && FINISHED_STATUSES.has(info.raw);
}

function matchesGenreFilter(item: MediaItem, genre: string): boolean {
  if (!genre || genre === 'All') return true;
  const normalized = normalizeGenreToken(genre);
  const itemGenres = item.genres.map(normalizeGenreToken);
  if (itemGenres.includes(normalized)) return true;
  const parts = genre.split('&').map(normalizeGenreToken);
  return itemGenres.some((g) => parts.includes(g));
}

export function matchesFilters(
  item: MediaItem,
  filter: MediaFilters,
  todayIso = localTodayIso()
): boolean {
  return (
    matchesGenreFilter(item, filter.genre) &&
    matchesSeasonFilter(item, filter.season) &&
    matchesStatusFilter(item, filter.release, todayIso) &&
    (filter.list === 'all' || Boolean(item.listStatuses?.includes(filter.list)))
  );
}
