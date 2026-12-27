import type { WatchParty } from '../types';
import { formatTime } from './format';

/** The room someone starts: "Mika's room". */
export function ownRoomName(displayName: string): string {
  return `${displayName}'s room`;
}

/** "2 watching" and "At 12:30" or "Paused at 12:30", or "1 person" while nothing plays. */
export function partyStatus(party: WatchParty): string[] {
  const count = party.people.length;
  if (!party.playing) return [count === 1 ? '1 person' : `${count} people`];
  return [
    `${count} watching`,
    `${party.paused ? 'Paused at' : 'At'} ${formatTime(party.position)}`,
  ];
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
