import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PLAYER_VOLUME,
  loadPlayerVolume,
  PLAYER_VOLUME_STORAGE_KEY,
  resolvePlaybackRate,
  savePlayerVolume,
} from '../playerVolume';

function makeStorage() {
  const data = new Map<string, string>();
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
  };
}

describe('player volume persistence', () => {
  it('returns default volume when storage is empty or malformed', () => {
    const storage = makeStorage();
    expect(loadPlayerVolume(storage)).toEqual(DEFAULT_PLAYER_VOLUME);

    storage.setItem(PLAYER_VOLUME_STORAGE_KEY, 'not-json');
    expect(loadPlayerVolume(storage)).toEqual(DEFAULT_PLAYER_VOLUME);
  });

  it('persists and reloads clamped volume and muted state', () => {
    const storage = makeStorage();
    savePlayerVolume({ volume: 44.6, muted: false }, storage);
    expect(loadPlayerVolume(storage)).toEqual({ volume: 45, muted: false });

    savePlayerVolume({ volume: 120, muted: true }, storage);
    expect(loadPlayerVolume(storage)).toEqual({ volume: 100, muted: true });

    savePlayerVolume({ volume: -5, muted: true }, storage);
    expect(loadPlayerVolume(storage)).toEqual({ volume: 0, muted: true });
  });
});

describe('resolvePlaybackRate', () => {
  it('plays at the speed the watch party sets', () => {
    expect(resolvePlaybackRate({ selectedRate: 1.5, isBoosted: false, syncRate: 1 })).toBe(1);
    expect(resolvePlaybackRate({ selectedRate: 1, isBoosted: true, syncRate: 0.95 })).toBe(0.95);
  });

  it('uses temporary 2x boost while holding Space and restores selected rate on release', () => {
    expect(resolvePlaybackRate({ selectedRate: 1.25, isBoosted: true, syncRate: null })).toBe(
      2
    );
    expect(resolvePlaybackRate({ selectedRate: 1.25, isBoosted: false, syncRate: null })).toBe(
      1.25
    );
  });
});
