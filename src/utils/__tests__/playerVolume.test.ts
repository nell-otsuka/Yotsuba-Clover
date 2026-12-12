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
  it('always locks playback to 1x while Syncplay is connected', () => {
    expect(resolvePlaybackRate({ selectedRate: 1.5, isBoosted: false, speedLocked: true })).toBe(1);
    expect(resolvePlaybackRate({ selectedRate: 1, isBoosted: true, speedLocked: true })).toBe(1);
  });

  it('uses temporary 2x boost while holding Space and restores selected rate on release', () => {
    expect(resolvePlaybackRate({ selectedRate: 1.25, isBoosted: true, speedLocked: false })).toBe(
      2
    );
    expect(resolvePlaybackRate({ selectedRate: 1.25, isBoosted: false, speedLocked: false })).toBe(
      1.25
    );
  });
});
