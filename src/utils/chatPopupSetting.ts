import type { ChatPopupModes } from '../types';
import { clampPopupLimit, DEFAULT_POPUP_LIMIT } from './chat';

export type { ChatPopupModes };

export const DEFAULT_CHAT_POPUP_MODES: ChatPopupModes = {
  fullscreen: true,
  cinema: true,
  normal: false,
  maxMessages: DEFAULT_POPUP_LIMIT,
};

/** Returns a safe, bounded ChatPopupModes object falling back to defaults for missing fields. */
export function normalizeChatPopupModes(modes?: Partial<ChatPopupModes> | null): ChatPopupModes {
  if (!modes || typeof modes !== 'object') {
    return { ...DEFAULT_CHAT_POPUP_MODES };
  }
  return {
    fullscreen:
      typeof modes.fullscreen === 'boolean'
        ? modes.fullscreen
        : DEFAULT_CHAT_POPUP_MODES.fullscreen,
    cinema:
      typeof modes.cinema === 'boolean' ? modes.cinema : DEFAULT_CHAT_POPUP_MODES.cinema,
    normal:
      typeof modes.normal === 'boolean' ? modes.normal : DEFAULT_CHAT_POPUP_MODES.normal,
    maxMessages: clampPopupLimit(modes.maxMessages),
  };
}

export function shouldShowChatPopups(
  modes: ChatPopupModes,
  view: { isFullscreen: boolean; isCinema: boolean }
): boolean {
  if (view.isFullscreen) return modes.fullscreen;
  if (view.isCinema) return modes.cinema;
  return modes.normal;
}
