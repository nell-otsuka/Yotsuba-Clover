import type { MediaItem } from '../types';
import { formatGB } from './downloads';
import { BYTES_PER_GB, totalItemBytes } from './storageBreakdown';

export {
  BYTES_PER_GB,
  computeCategoryStorageBreakdown,
  computeStorageBreakdown,
  storagePressureTone,
  totalItemBytes,
} from './storageBreakdown';
export type {
  CategoryStorageBreakdown,
  CategoryStorageSlice,
  StorageBreakdown,
  StorageGroup,
  StoragePressureTone,
} from './storageBreakdown';

export type StorageSortMode = 'largest' | 'smallest' | 'least-recently-watched';

/** Formats a byte count cleanly into KB, MB, GB or TB. */
export function formatStorageBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }
  if (bytes < BYTES_PER_GB) {
    return `${Number((bytes / (1024 * 1024)).toFixed(1))} MB`;
  }
  return formatGB(bytes / BYTES_PER_GB);
}

export interface StorageFilterOptions {
  query: string;
  sort: StorageSortMode;
}

/** Filters and sorts installed storage items by title query and sort mode. */
export function filterAndSortStorageItems(
  items: MediaItem[],
  { query, sort }: StorageFilterOptions
): MediaItem[] {
  const needle = query.trim().toLowerCase();
  const filtered = items.filter((item) => {
    if (!needle) return true;
    return (
      item.title.toLowerCase().includes(needle) ||
      Boolean(item.originalTitle && item.originalTitle.toLowerCase().includes(needle))
    );
  });

  const playedTime = (item: MediaItem): number => {
    if (!item.lastPlayedAt) return 0;
    const parsed = Date.parse(item.lastPlayedAt);
    return Number.isNaN(parsed) ? 0 : parsed;
  };

  return [...filtered].sort((a, b) => {
    const ba = totalItemBytes(a);
    const bb = totalItemBytes(b);

    if (sort === 'largest') {
      if (bb !== ba) return bb - ba;
      return a.title.localeCompare(b.title);
    }

    if (sort === 'smallest') {
      if (ba === 0 && bb === 0) return a.title.localeCompare(b.title);
      if (ba === 0) return 1;
      if (bb === 0) return -1;
      if (ba !== bb) return ba - bb;
      return a.title.localeCompare(b.title);
    }

    // least-recently-watched: never watched first, then oldest watched, ties broken by largest size
    const ta = playedTime(a);
    const tb = playedTime(b);
    if (ta !== tb) return ta - tb;
    if (bb !== ba) return bb - ba;
    return a.title.localeCompare(b.title);
  });
}

/** Formats an ISO last-played timestamp into a short relative label. */
export function formatLastWatched(lastPlayedAt?: string, nowMs = Date.now()): string {
  if (!lastPlayedAt) return 'Not watched by you';
  const ts = Date.parse(lastPlayedAt);
  if (Number.isNaN(ts)) return 'Not watched by you';
  const diffMs = Math.max(0, nowMs - ts);
  const days = Math.floor(diffMs / 86_400_000);
  if (days < 1) return 'Watched by you today';
  if (days === 1) return 'Watched by you yesterday';
  if (days < 30) return `Watched by you ${days} days ago`;
  const months = Math.floor(days / 30);
  if (months < 12) return `Watched by you ${months} ${months === 1 ? 'month' : 'months'} ago`;
  const years = Math.max(1, Math.floor(days / 365));
  return `Watched by you ${years} ${years === 1 ? 'year' : 'years'} ago`;
}
