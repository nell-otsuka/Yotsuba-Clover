import { WatchParty } from '../types';
import { formatTime } from './format';

export const LAST_SYNCPLAY_ROOM_KEY = 'yc_syncplay_last_room';

/** The room someone starts: "Nelly's room". */
export function ownRoomName(displayName: string): string {
  return `${displayName}'s room`;
}

/** Returns the last joined Syncplay room name from localStorage, or the fallback. */
export function readLastRoomName(fallback: string): string {
  try {
    const saved = window.localStorage.getItem(LAST_SYNCPLAY_ROOM_KEY)?.trim();
    return saved || fallback;
  } catch {
    return fallback;
  }
}

/** Persists the last joined Syncplay room name in localStorage. */
export function saveLastRoomName(roomName: string): void {
  const trimmed = roomName.trim();
  if (!trimmed) return;
  try {
    window.localStorage.setItem(LAST_SYNCPLAY_ROOM_KEY, trimmed);
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

/** "2 watching · 12:30", or "1 watching · Paused at 12:30". */
export function partyStatus(party: WatchParty): string {
  const where = party.paused
    ? `Paused at ${formatTime(party.position)}`
    : formatTime(party.position);
  return `${party.people.length} watching · ${where}`;
}

/**
 * The file to show next to someone in the room, or null. People in this app play what the room
 * plays, so theirs only shows when it differs. What someone plays in the Syncplay program cannot
 * be matched, so it always shows, as information rather than a warning.
 */
export function peerFileNote(
  peer: { fileName?: string; inApp?: boolean },
  currentFileName: string,
): string | null {
  const file = peer.fileName?.trim();
  if (!file) return null;
  if (peer.inApp && file.toLowerCase() === currentFileName.trim().toLowerCase()) return null;
  return file;
}

/** Whether this person is in the room already. */
export function isInParty(party: WatchParty, displayName: string): boolean {
  const name = displayName.toLowerCase();
  return party.people.some((person) => person.toLowerCase() === name);
}
