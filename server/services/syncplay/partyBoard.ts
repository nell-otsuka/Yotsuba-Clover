/**
 * The watch party rooms of the people on this server. A room lives while someone here is in it
 * and owns what is playing, so whoever joins lands on the same episode. Beyond the Syncplay
 * protocol the people in a room also tell each other who is waiting for their video to load and
 * which episode someone picked. People using the Syncplay program cannot see this; for them the
 * room just pauses and resumes.
 */
export interface PartyRoom {
  setWaiting(waiting: boolean): void;
  someoneElseWaiting(): boolean;
  /** This person picked something to watch, or says what they had open on joining. */
  pick(choice: WatchChoice): void;
  /** Chat metadata for an in-app member in this room, or undefined for external Syncplay clients. */
  identityFor(username: string): MemberIdentity | undefined;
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

export interface MemberIdentity {
  avatarUrl?: string;
  chatColor?: string;
  inApp?: boolean;
}

export type PartyEvent =
  | { kind: 'waiting'; username: string; waiting: boolean }
  | ({ kind: 'picked'; username: string; syncToRoom?: boolean } & WatchChoice);

/** Where a member's player is, and who is in the room as they see it. */
export interface MemberStatus {
  position: number;
  paused: boolean;
  people: string[];
}

export interface PartyMember {
  username: () => string;
  status: () => MemberStatus;
  onEvent: (event: PartyEvent) => void;
  identity?: () => MemberIdentity;
}

/** A room as the active rooms list shows it. */
export interface WatchParty {
  name: string;
  /** The Syncplay server the room is on, as `host:port`. */
  server: string;
  playing: { itemId: string; season?: number; episode?: number; label: string } | null;
  people: string[];
  position: number;
  paused: boolean;
}

interface Member extends PartyMember {
  waiting: boolean;
  /** The other title this person opened, which the room was told once. */
  openedId?: string;
}

interface Room {
  name: string;
  server: string;
  members: Set<Member>;
  /** What the room plays: the last pick, or what its first member had open. */
  playing: { username: string; choice: WatchChoice } | null;
}

export class PartyBoard {
  private readonly rooms = new Map<string, Room>();

  join(where: { name: string; server: string }, joiner: PartyMember): PartyRoom {
    const key = `${where.server}/${where.name}`;
    const room = this.rooms.get(key) ?? { ...where, members: new Set<Member>(), playing: null };
    this.rooms.set(key, room);
    const member: Member = { ...joiner, waiting: false };
    room.members.add(member);
    const tellOthers = (event: PartyEvent) => {
      for (const other of room.members) if (other !== member) other.onEvent(event);
    };
    const setWaiting = (waiting: boolean) => {
      if (member.waiting === waiting) return;
      member.waiting = waiting;
      tellOthers({ kind: 'waiting', username: member.username(), waiting });
    };
    return {
      setWaiting,
      someoneElseWaiting: () => [...room.members].some((m) => m !== member && m.waiting),
      pick: (choice) => {
        if (!choice.chosen && room.playing) {
          // The room keeps playing what it plays: the one joining follows it
          const { username, choice: playing } = room.playing;
          if (choice.itemId !== playing.itemId) {
            if (member.openedId !== choice.itemId) {
              tellOthers({ kind: 'picked', username: member.username(), ...choice });
            }
            member.openedId = choice.itemId;
            // Alone, nobody else watches what was open before
            if (member.status().people.length < 2) return;
          } else {
            member.openedId = undefined;
          }
          member.onEvent({
            kind: 'picked',
            username,
            ...playing,
            chosen: true,
            syncToRoom: true,
          });
          return;
        }
        room.playing = { username: member.username(), choice };
        tellOthers({ kind: 'picked', username: member.username(), ...choice });
      },
      identityFor: (username) => {
        const target = username.trim().toLowerCase();
        for (const m of room.members) {
          if (m.username().trim().toLowerCase() === target && m.identity) {
            return m.identity();
          }
        }
        return undefined;
      },
      leave: () => {
        setWaiting(false);
        room.members.delete(member);
        if (room.members.size === 0) this.rooms.delete(key);
      },
    };
  }

  /** The open rooms, busiest first. */
  list(): WatchParty[] {
    return [...this.rooms.values()]
      .map((room) => {
        const [first] = room.members;
        const status = first.status();
        const choice = room.playing?.choice;
        return {
          name: room.name,
          server: room.server,
          playing: choice
            ? {
                itemId: choice.itemId,
                season: choice.season,
                episode: choice.episode,
                label: choice.label,
              }
            : null,
          people: status.people,
          position: status.position,
          paused: status.paused,
        };
      })
      .sort((a, b) => b.people.length - a.people.length || a.name.localeCompare(b.name));
  }
}
