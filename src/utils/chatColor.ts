import { resolveSyncUsername } from './syncplayUnread';

export interface ChatColorPreset {
  id: string;
  label: string;
  hex: string;
}

export const DEFAULT_CHAT_COLOR = '#e4e4e7';

export const CHAT_COLOR_PRESETS: ChatColorPreset[] = [
  { id: 'white', label: 'White', hex: '#e4e4e7' },
  { id: 'rose', label: 'Rose', hex: '#fb7185' },
  { id: 'coral', label: 'Coral', hex: '#f87171' },
  { id: 'orange', label: 'Orange', hex: '#fb923c' },
  { id: 'amber', label: 'Amber', hex: '#fbbf24' },
  { id: 'lime', label: 'Lime', hex: '#a3e635' },
  { id: 'emerald', label: 'Emerald', hex: '#34d399' },
  { id: 'teal', label: 'Teal', hex: '#2dd4bf' },
  { id: 'sky', label: 'Sky', hex: '#38bdf8' },
  { id: 'blue', label: 'Blue', hex: '#60a5fa' },
  { id: 'indigo', label: 'Indigo', hex: '#818cf8' },
  { id: 'violet', label: 'Violet', hex: '#a78bfa' },
  { id: 'fuchsia', label: 'Fuchsia', hex: '#e879f9' },
  { id: 'pink', label: 'Pink', hex: '#f472b6' },
];

const HEX_COLOR_RE = /^#[0-9a-f]{6}$/i;

export function normalizeChatColor(raw?: string | null): string {
  if (typeof raw === 'string' && HEX_COLOR_RE.test(raw.trim())) {
    return raw.trim().toLowerCase();
  }
  return DEFAULT_CHAT_COLOR;
}

/** Picks dark or light text for high contrast on a colored avatar background. */
export function chatColorForeground(hex: string): '#09090b' | '#ffffff' {
  const norm = normalizeChatColor(hex);
  const r = parseInt(norm.slice(1, 3), 16);
  const g = parseInt(norm.slice(3, 5), 16);
  const b = parseInt(norm.slice(5, 7), 16);
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.58 ? '#09090b' : '#ffffff';
}

/**
 * Resolves the chat color for a sender. The signed-in user always gets their current live
 * preference so changing color updates existing messages and pills immediately.
 */
export function resolveChatColor(
  sender: string,
  storedColor?: string | null,
  currentUser?: { displayName: string; chatColor?: string } | null,
  assignedUsername?: string | null
): string {
  const effectiveUsername = resolveSyncUsername(assignedUsername, currentUser);
  if (
    currentUser &&
    effectiveUsername &&
    sender.trim().toLowerCase() === effectiveUsername.toLowerCase()
  ) {
    return normalizeChatColor(currentUser.chatColor);
  }
  return normalizeChatColor(storedColor);
}
