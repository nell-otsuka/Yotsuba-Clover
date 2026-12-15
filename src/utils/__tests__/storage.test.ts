import { describe, expect, it } from 'vitest';
import { computeStorageBreakdown } from '../storage';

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
  });

  it('keeps a visible sliver when media usage is very small on a large disk', () => {
    const tiny = computeStorageBreakdown(4000, 1000, 2);
    expect(tiny.mediaWidthPct).toBeGreaterThanOrEqual(0.75);
    expect(tiny.mediaWidthPct + tiny.otherWidthPct).toBeCloseTo(75, 2);
  });
});
