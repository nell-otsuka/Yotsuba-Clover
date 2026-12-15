import { describe, expect, it } from 'vitest';
import {
  DEFAULT_CHAT_POPUP_MODES,
  loadChatPopupModes,
  saveChatPopupModes,
  shouldShowChatPopups,
} from '../chatPopupSetting';

function memoryStorage(initial: Record<string, string> = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
  };
}

describe('chatPopupSetting', () => {
  it('returns defaults when nothing is saved', () => {
    expect(loadChatPopupModes(memoryStorage())).toEqual(DEFAULT_CHAT_POPUP_MODES);
  });

  it('migrates legacy off preference to all modes disabled', () => {
    const storage = memoryStorage({ yotsuba_chat_popups: 'off' });
    expect(loadChatPopupModes(storage)).toEqual({
      fullscreen: false,
      cinema: false,
      normal: false,
    });
  });

  it('persists and restores per-mode settings', () => {
    const storage = memoryStorage();
    const custom = { fullscreen: true, cinema: false, normal: true };
    saveChatPopupModes(custom, storage);
    expect(loadChatPopupModes(storage)).toEqual(custom);
  });

  it('evaluates overlay visibility independently for fullscreen, cinema, and normal modes', () => {
    const modes = { fullscreen: true, cinema: false, normal: true };
    expect(
      shouldShowChatPopups(modes, { isFullscreen: true, isCinema: false, fsChatOpen: false })
    ).toBe(true);
    expect(
      shouldShowChatPopups(modes, { isFullscreen: true, isCinema: false, fsChatOpen: true })
    ).toBe(false);
    expect(
      shouldShowChatPopups(modes, { isFullscreen: false, isCinema: true, fsChatOpen: false })
    ).toBe(false);
    expect(
      shouldShowChatPopups(modes, { isFullscreen: false, isCinema: false, fsChatOpen: false })
    ).toBe(true);
  });
});
