/**
 * What the people in one room on this server tell each other beyond the Syncplay protocol:
 * who is waiting for their video to load, and which episode someone picked. People using the
 * Syncplay program cannot see it; for them the room just pauses and resumes.
 */
export interface PartyRoom {
  setWaiting(waiting: boolean): void;
  someoneElseWaiting(): boolean;
  /** This person picked something to watch. */
  pick(choice: WatchChoice): void;
  leave(): void;
}

export interface WatchChoice {
  itemId: string;
  season?: number;
  episode?: number;
  /** What it is called, such as "Frieren - S01E03". */
  label: string;
  /** Picked on purpose, so the others follow. Otherwise it is only what they had open. */
  chosen: boolean;
}

export type PartyEvent =
  | { kind: 'waiting'; username: string; waiting: boolean }
  | ({ kind: 'picked'; username: string } & WatchChoice);

interface Member {
  username: () => string;
  onEvent: (event: PartyEvent) => void;
  waiting: boolean;
}

export class PartyBoard {
  private readonly rooms = new Map<string, Set<Member>>();

  /** `key` names the room and its Syncplay server. `onEvent` hears what the others do. */
  join(key: string, username: () => string, onEvent: (event: PartyEvent) => void): PartyRoom {
    const member: Member = { username, onEvent, waiting: false };
    const members = this.rooms.get(key) ?? new Set<Member>();
    members.add(member);
    this.rooms.set(key, members);
    const tellOthers = (event: PartyEvent) => {
      for (const other of members) if (other !== member) other.onEvent(event);
    };
    const setWaiting = (waiting: boolean) => {
      if (member.waiting === waiting) return;
      member.waiting = waiting;
      tellOthers({ kind: 'waiting', username: member.username(), waiting });
    };
    return {
      setWaiting,
      someoneElseWaiting: () => [...members].some((m) => m !== member && m.waiting),
      pick: (choice) => tellOthers({ kind: 'picked', username: member.username(), ...choice }),
      leave: () => {
        setWaiting(false);
        members.delete(member);
        if (members.size === 0) this.rooms.delete(key);
      },
    };
  }
}
