import { describe, expect, it } from 'vitest';
import {
  clampChatSoundVolume,
  DEFAULT_CHAT_SOUND_VOLUME,
  loadChatSoundEnabled,
  loadChatSoundVolume,
  saveChatSoundEnabled,
  saveChatSoundVolume,
} from '../chatSound';

function memoryStorage(initial: Record<string, string> = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
  };
}

describe('chatSound settings', () => {
  it('defaults to enabled and 60% volume', () => {
    const storage = memoryStorage();
    expect(loadChatSoundEnabled(storage)).toBe(true);
    expect(loadChatSoundVolume(storage)).toBe(DEFAULT_CHAT_SOUND_VOLUME);
  });

  it('persists enabled state and clamped volume', () => {
    const storage = memoryStorage();
    saveChatSoundEnabled(false, storage);
    saveChatSoundVolume(85, storage);
    expect(loadChatSoundEnabled(storage)).toBe(false);
    expect(loadChatSoundVolume(storage)).toBe(85);
    expect(clampChatSoundVolume(150)).toBe(100);
    expect(clampChatSoundVolume(-10)).toBe(0);
  });
});
