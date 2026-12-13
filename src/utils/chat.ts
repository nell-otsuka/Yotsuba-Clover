import { SyncMessage } from '../types';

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
