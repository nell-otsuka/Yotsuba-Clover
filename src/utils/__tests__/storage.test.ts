import { describe, expect, it } from 'vitest';
import {
  BYTES_PER_GB,
  computeStorageBreakdown,
  formatStorageBytes,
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
