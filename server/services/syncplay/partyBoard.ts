/**
 * What the people in one room on this server tell each other beyond the Syncplay protocol:
 * short notices, and who is waiting for their video to load. People using the Syncplay
 * program cannot see it; for them the room just pauses and resumes.
 */
export interface PartyRoom {
  /** Shows a line in everyone else's chat. */
  tell(text: string): void;
  setWaiting(waiting: boolean): void;
  someoneElseWaiting(): boolean;
  leave(): void;
}

interface Member {
  notice(text: string): void;
  waiting: boolean;
}

export class PartyBoard {
  private readonly rooms = new Map<string, Set<Member>>();

  /** `key` names the room and its Syncplay server. `notice` shows a line in this person's chat. */
  join(key: string, notice: (text: string) => void): PartyRoom {
    const member: Member = { notice, waiting: false };
    const members = this.rooms.get(key) ?? new Set<Member>();
    members.add(member);
    this.rooms.set(key, members);
    const others = () => [...members].filter((m) => m !== member);
    return {
      tell: (text) => {
        for (const other of others()) other.notice(text);
      },
      setWaiting: (waiting) => {
        member.waiting = waiting;
      },
      someoneElseWaiting: () => others().some((m) => m.waiting),
      leave: () => {
        members.delete(member);
        if (members.size === 0) this.rooms.delete(key);
      },
    };
  }
}
