import { WatchParty } from '../types';
import { formatTime } from './format';

/** The room someone starts: "Nelly's room". */
export function ownRoomName(displayName: string): string {
  return `${displayName}'s room`;
}

/** "2 watching · 12:30", or "1 watching · Paused at 12:30". */
export function partyStatus(party: WatchParty): string {
  const where = party.paused
    ? `Paused at ${formatTime(party.position)}`
    : formatTime(party.position);
  return `${party.people.length} watching · ${where}`;
}

/** Whether this person is in the room already. */
export function isInParty(party: WatchParty, displayName: string): boolean {
  const name = displayName.toLowerCase();
  return party.people.some((person) => person.toLowerCase() === name);
}
