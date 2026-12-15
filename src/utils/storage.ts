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
