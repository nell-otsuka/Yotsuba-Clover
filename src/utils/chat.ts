import type { SyncMessage } from '../types';

/** Messages from one person this close together share one name and avatar. */
const GROUP_GAP_MS = 5 * 60 * 1000;

/** Clock time of a chat message, like "9:42 PM". */
export function formatChatTime(at: number, locale?: string): string {
  return new Date(at).toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' });
}

/** Whether a message shows its sender's name and avatar, or joins the one above. */
export function startsChatGroup(prev: SyncMessage | null, msg: SyncMessage): boolean {
  if (!prev || prev.system) return true;
  if (prev.sender.toLowerCase() !== msg.sender.toLowerCase()) return true;
  return msg.at - prev.at > GROUP_GAP_MS;
}

/** How long a new message stays over the video. */
export const POPUP_MS = 6000;
export const DEFAULT_POPUP_LIMIT = 3;
export const MIN_POPUP_LIMIT = 1;
export const MAX_POPUP_LIMIT = 10;

export function clampPopupLimit(value: unknown): number {
  const n = typeof value === 'number' ? Math.round(value) : Number.NaN;
  if (!Number.isFinite(n)) return DEFAULT_POPUP_LIMIT;
  return Math.min(MAX_POPUP_LIMIT, Math.max(MIN_POPUP_LIMIT, n));
}

/** Chat messages to show over the video: new since `since`, not yet faded, including own messages. */
export function popupMessages(
  messages: readonly SyncMessage[],
  since: number,
  now: number,
  limit = DEFAULT_POPUP_LIMIT,
): SyncMessage[] {
  const max = clampPopupLimit(limit);
  return messages
    .filter((m) => !m.system)
    .filter((m) => m.at >= since && now - m.at < POPUP_MS)
    .slice(-max);
}
