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
      maxMessages: 3,
    });
  });

  it('persists and restores per-mode settings and max message limit', () => {
    const storage = memoryStorage();
    const custom = { fullscreen: true, cinema: false, normal: true, maxMessages: 6 };
    saveChatPopupModes(custom, storage);
    expect(loadChatPopupModes(storage)).toEqual(custom);
  });

  it('clamps out-of-range maxMessages values safely', () => {
    const storage = memoryStorage({
      yotsuba_chat_popup_modes: JSON.stringify({
        fullscreen: true,
        cinema: true,
        normal: false,
        maxMessages: 99,
      }),
    });
    expect(loadChatPopupModes(storage).maxMessages).toBe(10);
  });

  it('evaluates overlay visibility independently for fullscreen, cinema, and normal modes', () => {
    const modes = { fullscreen: true, cinema: false, normal: true, maxMessages: 3 };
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
