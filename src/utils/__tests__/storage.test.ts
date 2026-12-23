import { describe, expect, it } from 'vitest';
import {
  BYTES_PER_GB,
  computeStorageBreakdown,
  formatStorageBytes,
  storagePressureTone,
  totalItemBytes,
} from '../storage';

describe('computeStorageBreakdown', () => {
  it('separates media library usage from other host disk usage', () => {
    const res = computeStorageBreakdown(931, 49.1, 48.0);
    expect(res.usedPct).toBe(95);
    expect(res.mediaPct).toBe(5);
    expect(res.mediaGB).toBeCloseTo(48.0, 1);
    expect(res.otherGB).toBeCloseTo(833.9, 1);
    expect(res.mediaWidthPct + res.otherWidthPct).toBeCloseTo((881.9 / 931) * 100, 2);
  });

  it('clamps media usage to total used space and handles empty drives', () => {
    const clamped = computeStorageBreakdown(100, 90, 25);
    expect(clamped.mediaGB).toBe(10);
    expect(clamped.otherGB).toBe(0);
    expect(clamped.otherWidthPct).toBe(0);

    const empty = computeStorageBreakdown(0, 0, 10);
    expect(empty.usedPct).toBe(0);
    expect(empty.mediaWidthPct).toBe(0);
    expect(empty.usedGB).toBe(0);
    expect(empty.otherGB).toBe(0);

    const negative = computeStorageBreakdown(-10, 5, 10);
    expect(negative.usedPct).toBe(0);
    expect(negative.mediaWidthPct).toBe(0);
    expect(negative.otherWidthPct).toBe(0);
  });

  it('keeps a visible sliver when media usage is very small on a large disk', () => {
    const tiny = computeStorageBreakdown(4000, 1000, 2);
    expect(tiny.mediaWidthPct).toBeGreaterThanOrEqual(0.75);
    expect(tiny.mediaWidthPct + tiny.otherWidthPct).toBeCloseTo(75, 2);
  });
});

describe('formatStorageBytes and totalItemBytes', () => {
  it('formats bytes cleanly across KB, MB, and GB', () => {
    expect(formatStorageBytes(500)).toBe('1 KB');
    expect(formatStorageBytes(420 * 1024)).toBe('420 KB');
    expect(formatStorageBytes(1.5 * 1024 * 1024)).toBe('1.5 MB');
    expect(formatStorageBytes(3.8 * BYTES_PER_GB)).toBe('3.8 GB');
  });

  it('counts artwork bytes for Not Installed titles and combines both for downloaded titles', () => {
    expect(totalItemBytes({ libraryStatus: 'saved', sizeGB: 0, artworkBytes: 450_000 })).toBe(
      450_000
    );
    expect(totalItemBytes({ libraryStatus: 'saved', sizeGB: 0, artworkBytes: 0 })).toBe(0);
    expect(totalItemBytes({ libraryStatus: 'ready', sizeGB: 2, artworkBytes: 500_000 })).toBe(
      2 * BYTES_PER_GB + 500_000
    );
  });
});

describe('storagePressureTone', () => {
  it('returns neutral for invalid or zero total space', () => {
    expect(storagePressureTone(10, 0)).toBe('neutral');
    expect(storagePressureTone(10, -100)).toBe('neutral');
    expect(storagePressureTone(10, Number.NaN)).toBe('neutral');
    expect(storagePressureTone(10, Number.POSITIVE_INFINITY)).toBe('neutral');
    expect(storagePressureTone(Number.NaN, 500)).toBe('neutral');
    expect(storagePressureTone(Number.POSITIVE_INFINITY, 500)).toBe('neutral');
  });

  it('uses percentage thresholds on small drives (< 300 GB)', () => {
    // 200 GB drive: 5% = 10 GB, 15% = 30 GB
    expect(storagePressureTone(0, 200)).toBe('critical');
    expect(storagePressureTone(9.99, 200)).toBe('critical');
    expect(storagePressureTone(10, 200)).toBe('warning');
    expect(storagePressureTone(29.99, 200)).toBe('warning');
    expect(storagePressureTone(30, 200)).toBe('neutral');
    expect(storagePressureTone(120, 200)).toBe('neutral');

    // 100 GB drive: 5% = 5 GB, 15% = 15 GB
    expect(storagePressureTone(4.9, 100)).toBe('critical');
    expect(storagePressureTone(5, 100)).toBe('warning');
    expect(storagePressureTone(14.9, 100)).toBe('warning');
    expect(storagePressureTone(15, 100)).toBe('neutral');
  });

  it('uses absolute GB thresholds on medium drives (300 GB to 1 TB)', () => {
    // 300 GB boundary uses GB thresholds (>= 300 GB)
    expect(storagePressureTone(0, 300)).toBe('critical');
    expect(storagePressureTone(14.9, 300)).toBe('critical');
    expect(storagePressureTone(15, 300)).toBe('warning');
    expect(storagePressureTone(49.9, 300)).toBe('warning');
    expect(storagePressureTone(50, 300)).toBe('neutral');

    // 500 GB drive
    expect(storagePressureTone(10, 500)).toBe('critical');
    expect(storagePressureTone(15, 500)).toBe('warning');
    expect(storagePressureTone(49, 500)).toBe('warning');
    expect(storagePressureTone(50, 500)).toBe('neutral');

    // 1000 GB drive: 93% used (70 GB free) is still neutral
    expect(storagePressureTone(14.99, 1000)).toBe('critical');
    expect(storagePressureTone(15, 1000)).toBe('warning');
    expect(storagePressureTone(49.99, 1000)).toBe('warning');
    expect(storagePressureTone(50, 1000)).toBe('neutral');
    expect(storagePressureTone(70, 1000)).toBe('neutral');
  });

  it('uses absolute GB thresholds on multi-TB drives', () => {
    // 4 TB drive: 95% used (200 GB free) stays neutral
    expect(storagePressureTone(0, 4000)).toBe('critical');
    expect(storagePressureTone(14.9, 4000)).toBe('critical');
    expect(storagePressureTone(15, 4000)).toBe('warning');
    expect(storagePressureTone(49.9, 4000)).toBe('warning');
    expect(storagePressureTone(50, 4000)).toBe('neutral');
    expect(storagePressureTone(200, 4000)).toBe('neutral');
  });
});
