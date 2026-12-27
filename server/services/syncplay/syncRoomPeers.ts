import type { PartyEvent, PartyRoom } from './partyBoard.js';
import type { ParsedListMember, ParsedSetReady, ParsedSetUser } from './syncProtocol.js';

export interface SyncplayPeer {
  username: string;
  isReady: boolean;
  fileName?: string;
  avatarUrl?: string;
  /** Watching in this app, rather than with the Syncplay program. */
  inApp?: boolean;
}

interface PeerEntry {
  peer: SyncplayPeer;
  readyKnown: boolean;
}

export interface RoomPeersCallbacks {
  getUsername: () => string;
  getRoom: () => string;
  setReady: (isReady: boolean) => void;
  getIsReady: () => boolean;
  getPlaylistEmpty: () => boolean;
  onRestartCandidate: (username: string) => void;
  onClearRestartFor: (username: string) => void;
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

  constructor(private readonly cb: RoomPeersCallbacks) {}

  setParty(party: PartyRoom | null) {
    this.party?.leave();
    this.party = party;
  }

  clear() {
    this.party?.leave();
    this.party = null;
    this.peers.clear();
    this.loadingPeers.clear();
  }

  names(): string[] {
    return [...this.peers.keys()];
  }

  hasCompany(): boolean {
    const me = this.cb.getUsername();
    return [...this.peers.keys()].some((name) => name !== me);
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

  replaceFromList(members: ParsedListMember[]) {
    this.peers.clear();
    for (const { username, isReady, readyKnown, fileName } of members) {
      this.peers.set(username, { peer: { username, isReady, fileName }, readyKnown });
      if (readyKnown && username === this.cb.getUsername()) this.cb.setReady(isReady);
    }
    this.emit();
  }

  applySetUsers(users: ParsedSetUser[]) {
    const room = this.cb.getRoom();
    for (const user of users) {
      const elsewhere = user.roomName !== undefined && user.roomName !== room;
      if (elsewhere && !this.peers.has(user.username)) continue;
      if (user.left || elsewhere) {
        this.peers.delete(user.username);
        this.cb.onClearRestartFor(user.username);
        this.loadingPeers.delete(user.username);
        if (this.resumeExpectedFrom === user.username) this.resumeExpectedFrom = null;
        this.cb.onPeerLeft(user.username);
        continue;
      }
      const existing = this.peers.get(user.username) || {
        peer: { username: user.username, isReady: false },
        readyKnown: false,
      };
      if (user.joined) {
        this.cb.toBrowser({ type: 'system', text: `${user.username} joined` });
        if (this.cb.getPlaylistEmpty() && user.sharedPlaylists) {
          this.cb.onRestartCandidate(user.username);
        }
      }
      this.peers.set(user.username, {
        peer: { ...existing.peer, fileName: user.fileName ?? existing.peer.fileName },
        readyKnown: existing.readyKnown,
      });
    }
    this.emit();
  }

  applySetReady(ready: ParsedSetReady) {
    const existing = this.peers.get(ready.username) || {
      peer: { username: ready.username, isReady: false },
      readyKnown: false,
    };
    this.peers.set(ready.username, {
      peer: { ...existing.peer, isReady: ready.isReady },
      readyKnown: true,
    });
    if (ready.username === this.cb.getUsername() && ready.isExplicit) {
      this.cb.setReady(ready.isReady);
    }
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
    const me = this.cb.getUsername();
    if (!this.cb.getIsReady()) return me;
    for (const entry of this.peers.values()) {
      if (entry.peer.username !== me && entry.readyKnown && !entry.peer.isReady) {
        return entry.peer.username;
      }
    }
    return null;
  }

  notReadyText(name: string): string {
    return name === this.cb.getUsername() ? "You aren't ready" : `${name} isn't ready`;
  }

  emit() {
    const peers = Array.from(this.peers.values(), ({ peer }) => {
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
