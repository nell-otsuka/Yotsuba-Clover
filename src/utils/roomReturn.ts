import type { ExternalRoomRequest, SyncMessage } from '../types';

const KEY = 'yotsuba_room_return';
/** After this long, nobody expects to be back in the room by opening the page. */
const MAX_AGE_MS = 30 * 60_000;

/** What a page needs to go back into its room after a refresh. */
export interface RoomReturn {
  userId: string;
  room: ExternalRoomRequest;
  tabId: string;
  isReady: boolean;
  position: number;
  messages: SyncMessage[];
  lastSeenMessageId: number | null;
  at: number;
}

/**
 * Kept in the tab, and only while the page is hidden or closing. A second tab never gets a copy,
 * so it cannot join the same room twice.
 */
export function saveRoomReturn(storage: Storage, value: RoomReturn): void {
  try {
    storage.setItem(KEY, JSON.stringify(value));
  } catch {
    // Without storage, a refresh leaves the room
  }
}

export function forgetRoomReturn(storage: Storage): void {
  try {
    storage.removeItem(KEY);
  } catch {
    // Nothing was kept
  }
}

/** Reads it once. */
export function takeRoomReturn(storage: Storage, userId: string, now: number): RoomReturn | null {
  try {
    const saved = JSON.parse(storage.getItem(KEY) || 'null') as RoomReturn | null;
    forgetRoomReturn(storage);
    if (!saved || saved.userId !== userId || now - saved.at > MAX_AGE_MS) return null;
    return saved;
  } catch {
    return null;
  }
}
