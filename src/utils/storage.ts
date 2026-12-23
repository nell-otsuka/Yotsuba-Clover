export const BYTES_PER_GB = 1024 ** 3;

export type StoragePressureTone = 'neutral' | 'warning' | 'critical';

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

/** Formats a byte count cleanly into KB, MB, or GB. */
export function formatStorageBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }
  if (bytes < BYTES_PER_GB) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }
  return `${(bytes / BYTES_PER_GB).toFixed(1)} GB`;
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
