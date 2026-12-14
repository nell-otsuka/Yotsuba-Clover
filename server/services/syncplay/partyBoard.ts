/**
 * What the people in one room on this server tell each other beyond the Syncplay protocol:
 * who is waiting for their video to load. People using the Syncplay program cannot see it;
 * for them the room just pauses and resumes.
 */
export interface PartyRoom {
  setWaiting(waiting: boolean): void;
  someoneElseWaiting(): boolean;
  leave(): void;
}

/** Someone else in the room started or stopped waiting for their video to load. */
export type WaitingListener = (username: string, waiting: boolean) => void;

interface Member {
  username: () => string;
  onWaiting: WaitingListener;
  waiting: boolean;
}

export class PartyBoard {
  private readonly rooms = new Map<string, Set<Member>>();

  /** `key` names the room and its Syncplay server. */
  join(key: string, username: () => string, onWaiting: WaitingListener): PartyRoom {
    const member: Member = { username, onWaiting, waiting: false };
    const members = this.rooms.get(key) ?? new Set<Member>();
    members.add(member);
    this.rooms.set(key, members);
    const others = () => [...members].filter((m) => m !== member);
    return {
      setWaiting: (waiting) => {
        if (member.waiting === waiting) return;
        member.waiting = waiting;
        for (const other of others()) other.onWaiting(member.username(), waiting);
      },
      someoneElseWaiting: () => others().some((m) => m.waiting),
      leave: () => {
        if (member.waiting) {
          member.waiting = false;
          for (const other of others()) other.onWaiting(member.username(), false);
        }
        members.delete(member);
        if (members.size === 0) this.rooms.delete(key);
      },
    };
  }
}
