import { clampPopupLimit, DEFAULT_POPUP_LIMIT } from './chat';

const LEGACY_STORAGE_KEY = 'yotsuba_chat_popups';
const MODES_STORAGE_KEY = 'yotsuba_chat_popup_modes';

export interface ChatPopupModes {
  fullscreen: boolean;
  cinema: boolean;
  normal: boolean;
  maxMessages: number;
}

export const DEFAULT_CHAT_POPUP_MODES: ChatPopupModes = {
  fullscreen: true,
  cinema: true,
  normal: false,
  maxMessages: DEFAULT_POPUP_LIMIT,
};

/** Loads per-mode chat overlay preferences, migrating the legacy boolean key if present. */
export function loadChatPopupModes(
  storage: Pick<Storage, 'getItem'> = window.localStorage
): ChatPopupModes {
  try {
    const raw = storage.getItem(MODES_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<ChatPopupModes>;
      return {
        fullscreen:
          typeof parsed.fullscreen === 'boolean'
            ? parsed.fullscreen
            : DEFAULT_CHAT_POPUP_MODES.fullscreen,
        cinema:
          typeof parsed.cinema === 'boolean' ? parsed.cinema : DEFAULT_CHAT_POPUP_MODES.cinema,
        normal:
          typeof parsed.normal === 'boolean' ? parsed.normal : DEFAULT_CHAT_POPUP_MODES.normal,
        maxMessages: clampPopupLimit(parsed.maxMessages),
      };
    }
    if (storage.getItem(LEGACY_STORAGE_KEY) === 'off') {
      return {
        fullscreen: false,
        cinema: false,
        normal: false,
        maxMessages: DEFAULT_POPUP_LIMIT,
      };
    }
  } catch {
    // Fall back to defaults when storage is unavailable or malformed
  }
  return { ...DEFAULT_CHAT_POPUP_MODES };
}

export function saveChatPopupModes(
  modes: ChatPopupModes,
  storage: Pick<Storage, 'setItem'> = window.localStorage
): void {
  try {
    storage.setItem(MODES_STORAGE_KEY, JSON.stringify(modes));
  } catch {
    // Private mode can refuse storage
  }
}

export function shouldShowChatPopups(
  modes: ChatPopupModes,
  view: { isFullscreen: boolean; isCinema: boolean; fsChatOpen: boolean }
): boolean {
  if (view.isFullscreen) return !view.fsChatOpen && modes.fullscreen;
  if (view.isCinema) return modes.cinema;
  return modes.normal;
}
