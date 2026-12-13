import { describe, expect, it } from 'vitest';
import { WatchSaveGuard } from '../watchSaveGuard';

describe('WatchSaveGuard', () => {
  it('lets a reload replace progress that did not change', () => {
    const guard = new WatchSaveGuard();
    const reload = guard.reloadStarted();
    expect(guard.keepsLocal('a', reload)).toBe(false);
  });

  it('keeps local progress while a save is in flight', () => {
    const guard = new WatchSaveGuard();
    guard.saveStarted('a');
    const reload = guard.reloadStarted();
    expect(guard.keepsLocal('a', reload)).toBe(true);
    expect(guard.keepsLocal('b', reload)).toBe(false);
  });

  it('keeps progress saved after a reload started', () => {
    const guard = new WatchSaveGuard();
    const reload = guard.reloadStarted();
    guard.saveStarted('a');
    guard.saveEnded('a');
    expect(guard.keepsLocal('a', reload)).toBe(true);
  });

  it('trusts a reload that started after the save finished', () => {
    const guard = new WatchSaveGuard();
    guard.saveStarted('a');
    guard.saveEnded('a');
    expect(guard.keepsLocal('a', guard.reloadStarted())).toBe(false);
  });

  it('keeps a local change made after a reload started', () => {
    const guard = new WatchSaveGuard();
    const reload = guard.reloadStarted();
    guard.changed('a');
    expect(guard.keepsLocal('a', reload)).toBe(true);
  });
});
