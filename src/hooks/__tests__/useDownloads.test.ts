import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { downloadsApi } from '../../api/downloadsApi';
import { hasUnannouncedGone, useDownloads } from '../useDownloads';

describe('useDownloads', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('waits for the first answer also when someone signs in late', async () => {
    vi.useFakeTimers();
    vi.spyOn(downloadsApi, 'getOverview').mockReturnValue(new Promise(() => {}));
    vi.spyOn(downloadsApi, 'getRecent').mockReturnValue(new Promise(() => {}));
    const options = { notify: vi.fn(), items: [], onFinished: vi.fn() };
    const { result, rerender } = renderHook(({ canView }) => useDownloads({ ...options, canView }), {
      initialProps: { canView: false },
    });
    await act(() => vi.advanceTimersByTimeAsync(5000));
    rerender({ canView: true });
    expect(result.current.isSettled).toBe(false);
    await act(() => vi.advanceTimersByTimeAsync(5000));
    expect(result.current.isSettled).toBe(true);
  });
});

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
