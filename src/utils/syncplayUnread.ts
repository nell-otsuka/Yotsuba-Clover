import type { SyncMessage } from '../types';

/** The name in the room, which the server changes when it is already taken. */
export function resolveSyncUsername(
  assignedUsername: string | null | undefined,
  currentUser: { displayName: string } | null | undefined
): string {
  return assignedUsername?.trim() || currentUser?.displayName.trim() || '';
}

function isIncoming(msg: SyncMessage, meLower: string): boolean {
  return !msg.system && msg.sender.trim().toLowerCase() !== meLower;
}

export function getLatestIncomingMessageId(
  messages: readonly SyncMessage[],
  currentUserName: string
): number | null {
  const meLower = currentUserName.trim().toLowerCase();
  for (let i = messages.length - 1; i >= 0; i--) {
    const msg = messages[i];
    if (isIncoming(msg, meLower)) {
      return msg.id;
    }
  }
  return null;
}

/**
 * Returns the ID of the first incoming message after `lastSeenMessageId`, or null when all
 * incoming messages have already been seen.
 */
export function getFirstUnreadIncomingMessageId(
  messages: readonly SyncMessage[],
  currentUserName: string,
  lastSeenMessageId: number | null
): number | null {
  const meLower = currentUserName.trim().toLowerCase();
  if (lastSeenMessageId === null) {
    for (const msg of messages) {
      if (isIncoming(msg, meLower)) return msg.id;
    }
    return null;
  }

  const seenIdx = messages.findIndex((m) => m.id === lastSeenMessageId);
  if (seenIdx >= 0) {
    for (let i = seenIdx + 1; i < messages.length; i++) {
      if (isIncoming(messages[i], meLower)) return messages[i].id;
    }
    return null;
  }

  // If the last seen message aged out of the rolling buffer, compare numeric IDs
  for (const msg of messages) {
    if (isIncoming(msg, meLower) && msg.id > lastSeenMessageId) {
      return msg.id;
    }
  }
  return null;
}

/** Advances the seen watermark monotonically without regressing to an older message. */
export function advanceLastSeenMessageId(
  current: number | null,
  candidate: number | null
): number | null {
  if (candidate === null) return current;
  if (current === null) return candidate;
  return candidate > current ? candidate : current;
}

export function hasUnreadIncomingMessages(
  messages: readonly SyncMessage[],
  currentUserName: string,
  lastSeenMessageId: number | null
): boolean {
  return getFirstUnreadIncomingMessageId(messages, currentUserName, lastSeenMessageId) !== null;
}
