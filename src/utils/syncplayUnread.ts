import { SyncMessage } from '../types';

export function getLatestIncomingMessageId(
  messages: readonly SyncMessage[],
  currentUserName: string
): number | null {
  const meLower = currentUserName.trim().toLowerCase();
  for (let i = messages.length - 1; i >= 0; i--) {
    const msg = messages[i];
    if (!msg.system && msg.sender.trim().toLowerCase() !== meLower) {
      return msg.id;
    }
  }
  return null;
}

export function hasUnreadIncomingMessages(
  messages: readonly SyncMessage[],
  currentUserName: string,
  lastSeenMessageId: number | null
): boolean {
  const latestId = getLatestIncomingMessageId(messages, currentUserName);
  if (latestId === null) return false;
  return lastSeenMessageId !== latestId;
}
