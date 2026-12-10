import { describe, expect, it } from 'vitest';
import { shouldReloadForMissingView } from '../lazyView';

function memoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
  } as Storage;
}

describe('shouldReloadForMissingView', () => {
  it('reloads once, then waits before trying again', () => {
    const storage = memoryStorage();
    const start = 1_700_000_000_000;
    expect(shouldReloadForMissingView(storage, start)).toBe(true);
    expect(shouldReloadForMissingView(storage, start + 5_000)).toBe(false);
    expect(shouldReloadForMissingView(storage, start + 31_000)).toBe(true);
  });
});
