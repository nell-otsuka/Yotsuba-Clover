import { describe, expect, it } from 'vitest';
import { hasUnannouncedGone } from '../useDownloads';

describe('hasUnannouncedGone', () => {
  it('suppresses cancelled or dismissed IDs before pruning them from the set', () => {
    const before = new Map([['dl-1', 'downloading' as const]]);
    const nextSteps = new Map<string, 'downloading'>();
    const suppressed = new Set(['dl-1']);

    expect(hasUnannouncedGone(before, nextSteps, suppressed)).toBe(false);
    expect(suppressed.size).toBe(0);
  });

  it('reports unsuppressed in-flight disappearances and ignores failed or ready', () => {
    const suppressed = new Set<string>();
    expect(
      hasUnannouncedGone(new Map([['dl-1', 'downloading']]), new Map(), suppressed)
    ).toBe(true);
    expect(
      hasUnannouncedGone(new Map([['dl-2', 'ready']]), new Map(), suppressed)
    ).toBe(false);
    expect(
      hasUnannouncedGone(new Map([['dl-3', 'failed']]), new Map(), suppressed)
    ).toBe(false);
  });
});
