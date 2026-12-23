import { describe, expect, it } from 'vitest';
import {
  DEFAULT_CHAT_POPUP_MODES,
  normalizeChatPopupModes,
  shouldShowChatPopups,
} from '../chatPopupSetting';

describe('chatPopupSetting', () => {
  it('returns defaults when nothing is provided', () => {
    expect(normalizeChatPopupModes()).toEqual(DEFAULT_CHAT_POPUP_MODES);
    expect(normalizeChatPopupModes(null)).toEqual(DEFAULT_CHAT_POPUP_MODES);
  });

  it('keeps valid per-mode settings and max message limit', () => {
    const custom = { fullscreen: true, cinema: false, normal: true, maxMessages: 6 };
    expect(normalizeChatPopupModes(custom)).toEqual(custom);
  });

  it('clamps out-of-range maxMessages and falls back for invalid fields', () => {
    expect(
      normalizeChatPopupModes({
        fullscreen: true,
        cinema: true,
        normal: false,
        maxMessages: 99,
      })
    ).toEqual({
      fullscreen: true,
      cinema: true,
      normal: false,
      maxMessages: 10,
    });
    expect(
      normalizeChatPopupModes({
        fullscreen: 'yes' as unknown as boolean,
        maxMessages: Number.NaN,
      })
    ).toEqual(DEFAULT_CHAT_POPUP_MODES);
  });

  it('evaluates overlay visibility independently for fullscreen, cinema, and normal modes', () => {
    const modes = { fullscreen: true, cinema: false, normal: true, maxMessages: 3 };
    expect(shouldShowChatPopups(modes, { isFullscreen: true, isCinema: false })).toBe(true);
    expect(shouldShowChatPopups(modes, { isFullscreen: false, isCinema: true })).toBe(false);
    expect(shouldShowChatPopups(modes, { isFullscreen: false, isCinema: false })).toBe(true);
  });
});
