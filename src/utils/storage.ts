import type { MediaItem } from '../types';
import { formatGB } from './downloads';

export const BYTES_PER_GB = 1024 ** 3;

export type StoragePressureTone = 'neutral' | 'warning' | 'critical';
export type StorageSortMode = 'largest' | 'smallest' | 'least-recently-watched';

/**
 * Classifies remaining disk space into a display pressure tone.
 * Uses free GB thresholds on drives >= 300 GB and percentage thresholds on smaller drives.
 */
export function storagePressureTone(
  freeSpaceGB: number,
  totalSpaceGB: number
): StoragePressureTone {
  if (!Number.isFinite(totalSpaceGB) || !Number.isFinite(freeSpaceGB) || totalSpaceGB <= 0) {
    return 'neutral';
  }
  if (totalSpaceGB < 300) {
    const freePct = (freeSpaceGB / totalSpaceGB) * 100;
    if (freePct < 5) return 'critical';
    if (freePct < 15) return 'warning';
    return 'neutral';
  }
  if (freeSpaceGB < 15) return 'critical';
  if (freeSpaceGB < 50) return 'warning';
  return 'neutral';
}

export interface StorageBreakdown {
  usedGB: number;
  mediaGB: number;
  otherGB: number;
  usedPct: number;
  mediaPct: number;
  otherPct: number;
  mediaWidthPct: number;
  otherWidthPct: number;
}

/** Total disk usage in bytes for an item (media files + stored custom artwork). */
export function totalItemBytes(item: {
  libraryStatus?: string;
  sizeGB?: number;
  artworkBytes?: number;
}): number {
  const mediaBytes =
    item.libraryStatus === 'ready' && item.sizeGB && item.sizeGB > 0
      ? item.sizeGB * BYTES_PER_GB
      : 0;
  const artworkBytes = item.artworkBytes && item.artworkBytes > 0 ? item.artworkBytes : 0;
  return mediaBytes + artworkBytes;
}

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

/** Splits total host disk usage into media library vs other host files. */
export function computeStorageBreakdown(
  totalSpaceGB: number,
  freeSpaceGB: number,
  totalMediaGB: number
): StorageBreakdown {
  const safeTotal = Math.max(0, Number.isFinite(totalSpaceGB) ? totalSpaceGB : 0);
  const safeFree = Math.max(0, Math.min(safeTotal, Number.isFinite(freeSpaceGB) ? freeSpaceGB : 0));
  const usedGB = Math.max(0, safeTotal - safeFree);
  const mediaGB = Math.max(0, Math.min(usedGB, Number.isFinite(totalMediaGB) ? totalMediaGB : 0));
  const otherGB = Math.max(0, usedGB - mediaGB);

  if (safeTotal <= 0) {
    return {
      usedGB: 0,
      mediaGB: 0,
      otherGB: 0,
      usedPct: 0,
      mediaPct: 0,
      otherPct: 0,
      mediaWidthPct: 0,
      otherWidthPct: 0,
    };
  }

  const rawUsedPct = Math.min(100, (usedGB / safeTotal) * 100);
  const usedPct = Math.min(99, Math.round(rawUsedPct));
  const rawMediaPct = Math.min(rawUsedPct, (mediaGB / safeTotal) * 100);
  const mediaPct = Math.round(rawMediaPct);
  const otherPct = Math.max(0, usedPct - mediaPct);

  // Give any non-zero media library at least a tiny visible sliver on large drives
  const mediaWidthPct = mediaGB > 0 ? Math.min(rawUsedPct, Math.max(0.75, rawMediaPct)) : 0;
  const otherWidthPct = Math.max(0, rawUsedPct - mediaWidthPct);

  return {
    usedGB,
    mediaGB,
    otherGB,
    usedPct,
    mediaPct,
    otherPct,
    mediaWidthPct,
    otherWidthPct,
  };
}

export interface CategoryStorageSlice {
  id: string;
  bytes: number;
  gb: number;
  count: number;
  /** Share of total disk space (0-100 rounded integer). */
  pct: number;
  /** Share of total media library usage (0-100 rounded integer). */
  mediaPct: number;
  /** Visual segment width as a percentage of total disk space (0-100). */
  widthPct: number;
}

export interface CategoryStorageBreakdown {
  usedGB: number;
  usedPct: number;
  mediaGB: number;
  rawMediaGB: number;
  mediaBytes: number;
  mediaPct: number;
  otherGB: number;
  otherPct: number;
  otherWidthPct: number;
  freeGB: number;
  freePct: number;
  pressureTone: StoragePressureTone;
  totalInstalledCount: number;
  /** One for each group, in the same order. */
  slices: CategoryStorageSlice[];
}

const MIN_CATEGORY_SLIVER_PCT = 0.5;

/** A collection and the titles counted in it. No title is in two groups. */
export interface StorageGroup {
  id: string;
  items: Pick<MediaItem, 'libraryStatus' | 'sizeGB' | 'artworkBytes'>[];
}

/** Breaks host disk usage down across collections, other files, and free space. */
export function computeCategoryStorageBreakdown(
  groups: StorageGroup[],
  totalSpaceGB: number,
  freeSpaceGB: number
): CategoryStorageBreakdown {
  const rawBytes = groups.map(({ items }) =>
    items.reduce((sum, item) => sum + totalItemBytes(item), 0)
  );
  const counts = groups.map(
    ({ items }) => items.filter((item) => item.libraryStatus === 'ready').length
  );
  const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);

  const mediaBytes = sum(rawBytes);
  const rawMediaGB = mediaBytes / BYTES_PER_GB;
  const base = computeStorageBreakdown(totalSpaceGB, freeSpaceGB, rawMediaGB);
  const safeTotal = Math.max(0, Number.isFinite(totalSpaceGB) ? totalSpaceGB : 0);
  const safeFree = Math.max(0, Math.min(safeTotal, Number.isFinite(freeSpaceGB) ? freeSpaceGB : 0));
  const rawUsedPct = safeTotal > 0 ? Math.min(100, (base.usedGB / safeTotal) * 100) : 0;
  const freePct = safeTotal > 0 ? Math.max(0, 100 - base.usedPct) : 0;
  const pressureTone = storagePressureTone(freeSpaceGB, totalSpaceGB);
  const totalInstalledCount = sum(counts);

  const widthPcts = groups.map(() => 0);
  if (safeTotal > 0 && mediaBytes > 0 && rawUsedPct > 0) {
    const active = groups.map((_, cat) => cat).filter((cat) => rawBytes[cat] > 0);
    const minTotal = active.length * MIN_CATEGORY_SLIVER_PCT;
    const canEnforceMin = rawUsedPct >= minTotal;
    const targetMediaWidth = Math.min(
      rawUsedPct,
      Math.max(base.mediaWidthPct, canEnforceMin ? minTotal : 0)
    );

    if (canEnforceMin) {
      const small = active.filter(
        (cat) => (rawBytes[cat] / mediaBytes) * targetMediaWidth < MIN_CATEGORY_SLIVER_PCT
      );
      const smallSet = new Set(small);
      const large = active.filter((cat) => !smallSet.has(cat));
      const reserved = small.length * MIN_CATEGORY_SLIVER_PCT;
      const remaining = Math.max(0, targetMediaWidth - reserved);
      const largeBytes = sum(large.map((cat) => rawBytes[cat]));

      for (const cat of small) {
        widthPcts[cat] = MIN_CATEGORY_SLIVER_PCT;
      }
      for (const cat of large) {
        widthPcts[cat] = largeBytes > 0 ? (rawBytes[cat] / largeBytes) * remaining : 0;
      }
    } else {
      for (const cat of active) {
        widthPcts[cat] = (rawBytes[cat] / mediaBytes) * targetMediaWidth;
      }
    }
  }

  const totalMediaWidth = sum(widthPcts);
  const otherWidthPct = safeTotal > 0 ? Math.max(0, rawUsedPct - totalMediaWidth) : 0;

  const slices = groups.map(({ id }, cat): CategoryStorageSlice => {
    const bytes = rawBytes[cat];
    const gb = bytes / BYTES_PER_GB;
    const pct = safeTotal > 0 ? Math.round((gb / safeTotal) * 100) : 0;
    const mediaPct = mediaBytes > 0 ? Math.round((bytes / mediaBytes) * 100) : 0;
    return {
      id,
      bytes,
      gb,
      count: counts[cat],
      pct,
      mediaPct,
      widthPct: widthPcts[cat],
    };
  });

  return {
    usedGB: base.usedGB,
    usedPct: base.usedPct,
    mediaGB: base.mediaGB,
    rawMediaGB,
    mediaBytes,
    mediaPct: base.mediaPct,
    otherGB: base.otherGB,
    otherPct: base.otherPct,
    otherWidthPct,
    freeGB: safeFree,
    freePct,
    pressureTone,
    totalInstalledCount,
    slices,
  };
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
