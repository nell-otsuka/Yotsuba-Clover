import type { PartyEvent, PartyRoom } from './partyBoard.js';
import type { SessionSettings } from './syncSession.js';
import type { ParsedListMember, ParsedSetReady, ParsedSetUser } from './syncProtocol.js';

export interface SyncplayPeer {
  username: string;
  isReady: boolean;
  fileName?: string;
  avatarUrl?: string;
  /** Watching in this app, rather than with the Syncplay program. */
  inApp?: boolean;
}

interface PeerEntry extends SyncplayPeer {
  /** False until this person said whether they are ready. */
  readyKnown: boolean;
}

export interface RoomPeersCallbacks {
  onPeerJoined: (user: ParsedSetUser) => void;
  onPeerLeft: (username: string) => void;
  onPickGrace: () => void;
  onReadyChanged: () => void;
  toBrowser: (message: Record<string, unknown>) => void;
}

/** Tracks peers, readiness, and loading state inside one Syncplay room. */
export class SyncRoomPeers {
  private readonly peers = new Map<string, PeerEntry>();
  private readonly loadingPeers = new Set<string>();
  private resumeExpectedFrom: string | null = null;
  private party: PartyRoom | null = null;

  constructor(
    /** The session's own settings, which the room can change. */
    private readonly me: Pick<SessionSettings, 'username' | 'room' | 'isReady'>,
    private readonly cb: RoomPeersCallbacks
  ) {}

  setParty(party: PartyRoom | null) {
    this.party?.leave();
    this.party = party;
  }

  clear() {
    this.setParty(null);
    this.peers.clear();
    this.loadingPeers.clear();
  }

  names(): string[] {
    return [...this.peers.keys()];
  }

  hasCompany(): boolean {
    return this.names().some((name) => name !== this.me.username);
  }

  isLoadingPeer(username: string): boolean {
    return this.loadingPeers.has(username);
  }

  consumeExpectedResume(username: string, pauseFlipped: boolean): boolean {
    const expected = username === this.resumeExpectedFrom;
    if (pauseFlipped) this.resumeExpectedFrom = null;
    return expected;
  }

  identityFor(username: string) {
    return this.party?.identityFor(username);
  }

  someoneElseWaiting(): boolean {
    return Boolean(this.party?.someoneElseWaiting());
  }

  setWaiting(waiting: boolean) {
    this.party?.setWaiting(waiting);
  }

  pick(choice: Parameters<PartyRoom['pick']>[0]) {
    this.party?.pick(choice);
  }

  private update(username: string, patch: Partial<PeerEntry>) {
    const known = this.peers.get(username) ?? { username, isReady: false, readyKnown: false };
    this.peers.set(username, { ...known, ...patch });
  }

  private remove(username: string) {
    this.peers.delete(username);
    this.loadingPeers.delete(username);
    if (this.resumeExpectedFrom === username) this.resumeExpectedFrom = null;
    this.cb.onPeerLeft(username);
  }

  replaceFromList(members: ParsedListMember[]) {
    this.peers.clear();
    for (const { username, isReady, readyKnown, fileName } of members) {
      this.update(username, { isReady, readyKnown, fileName });
      if (readyKnown && username === this.me.username) this.me.isReady = isReady;
    }
    this.emit();
  }

  applySetUsers(users: ParsedSetUser[]) {
    for (const user of users) {
      const elsewhere = user.roomName !== undefined && user.roomName !== this.me.room;
      if (elsewhere && !this.peers.has(user.username)) continue;
      if (user.left || elsewhere) {
        this.remove(user.username);
        continue;
      }
      if (user.joined) this.cb.onPeerJoined(user);
      this.update(user.username, user.fileName === undefined ? {} : { fileName: user.fileName });
    }
    this.emit();
  }

  applySetReady({ username, isReady, isExplicit }: ParsedSetReady) {
    this.update(username, { isReady, readyKnown: true });
    if (username === this.me.username && isExplicit) this.me.isReady = isReady;
    this.emit();
    this.cb.onReadyChanged();
  }

  handlePartyEvent(event: PartyEvent) {
    if (event.kind === 'picked') {
      const { kind: _kind, syncToRoom, ...pick } = event;
      if (pick.chosen && !syncToRoom) this.cb.onPickGrace();
      this.cb.toBrowser({ type: 'picked', ...pick, ...(syncToRoom ? { syncToRoom } : {}) });
      return;
    }
    if (event.waiting) {
      this.loadingPeers.add(event.username);
      this.cb.toBrowser({ type: 'system', text: `Waiting for ${event.username} to load` });
      return;
    }
    if (this.loadingPeers.delete(event.username) && this.peers.has(event.username)) {
      this.resumeExpectedFrom = event.username;
    }
  }

  notReady(): string | null {
    const me = this.me.username;
    if (!this.me.isReady) return me;
    for (const { username, readyKnown, isReady } of this.peers.values()) {
      if (username !== me && readyKnown && !isReady) return username;
    }
    return null;
  }

  notReadyText(name: string): string {
    return name === this.me.username ? "You aren't ready" : `${name} isn't ready`;
  }

  private emit() {
    const peers = Array.from(this.peers.values(), ({ readyKnown: _readyKnown, ...peer }) => {
      const identity = this.party?.identityFor(peer.username);
      return {
        ...peer,
        avatarUrl: identity?.avatarUrl,
        chatColor: identity?.chatColor,
        inApp: Boolean(identity?.inApp),
      };
    });
    this.cb.toBrowser({ type: 'peers', peers });
  }
}
