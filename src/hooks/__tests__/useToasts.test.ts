import { afterEach, describe, expect, it, vi } from 'vitest';
import { clearTimerMap } from '../useToasts';

describe('clearTimerMap', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('clears every tracked timer and empties the map', () => {
    const cleared: number[] = [];
    vi.stubGlobal('window', {
      clearTimeout: (id: number) => cleared.push(id),
    });

    const timers = new Map<number, number>([
      [1, 101],
      [2, 202],
      [3, 303],
    ]);

    clearTimerMap(timers);
    expect(cleared).toEqual([101, 202, 303]);
    expect(timers.size).toBe(0);
  });
});
