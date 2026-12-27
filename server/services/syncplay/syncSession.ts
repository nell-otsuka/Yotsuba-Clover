import crypto from 'node:crypto';
import { MemberStatus, PartyMember, PartyRoom, PartyEvent, WatchChoice } from './partyBoard.js';
import { PingService } from './pingService.js';
import { PlayerCommand, SyncClient } from './syncClient.js';

export interface SyncplayPeer {
  username: string;
  isReady: boolean;
  fileName?: string;
  avatarUrl?: string;
  /** Watching in this app, rather than with the Syncplay program. */
  inApp?: boolean;
}

export interface SessionSettings {
  username: string;
  room: string;
  password?: string;
  fileName: string;
  durationSec: number;
  isReady: boolean;
  /** Where the player is when joining. */
  position: number;
  paused: boolean;
  /** Coming back after a refresh or a lost connection. */
  isReturn?: boolean;
}

/** Where a session sends its messages: the Syncplay server, the browser page and the room. */
export interface SessionLinks {
  toServer(message: Record<string, unknown>): void;
  toBrowser(message: Record<string, unknown>): void;
  joinParty(member: PartyMember): PartyRoom;
}

/** Weight of the old value in the browser round trip average. */
const BROWSER_RTT_WEIGHT = 0.8;

/**
 * The Syncplay program restarts the room at 0:00 when its file is the first in the shared
 * playlist. States below this many seconds are refused until this long after that.
 */
const RESTART_BELOW_SEC = 5;
const RESTART_WAIT_SEC = 15;
const RESTART_JOIN_WAIT_SEC = 10;
/** How long after another member picks an episode to skip seeking to the old episode position on setFile. */
const PICK_SWITCH_GRACE_SEC = 15;

/** Turns a Syncplay server Error object into a clear message for the user. */
function formatServerError(raw: unknown): string {
  const msg =
    raw && typeof raw === 'object' && typeof (raw as { message?: unknown }).message === 'string'
      ? (raw as { message: string }).message.trim()
      : '';
  if (/wrong password/i.test(msg)) return 'Wrong server password';
  if (/password/i.test(msg)) return 'This server requires a password';
  if (msg.length > 0 && msg.length <= 140) return msg;
  return 'The room refused the connection';
}

/** 754 -> "12:34", 3723 -> "1:02:03". */
export function formatClock(totalSec: number): string {
  const sec = Math.max(0, Math.floor(totalSec));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = String(sec % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}

type ServerState = {
  playstate?: {
    position?: number;
    paused?: boolean;
    doSeek?: boolean;
    setBy?: string | null;
  };
  ping?: { latencyCalculation?: number; clientLatencyCalculation?: number; serverRtt?: number };
  ignoringOnTheFly?: { server?: number; client?: number };
};

/**
 * One person in a watch party, between their browser and the Syncplay server. Speaks the
 * Syncplay client protocol (ported from the official client: the `ignoringOnTheFly`
 * handshake, ping and message age), keeps the room's member list, and turns the room state
 * into commands for the browser player through `SyncClient`. Holds no sockets or timers.
 */
interface PeerEntry {
  peer: SyncplayPeer;
  readyKnown: boolean;
}

export class SyncSession {
  readonly settings: SessionSettings;
  private readonly sync: SyncClient;
  private readonly ping: PingService;
  private readonly peers = new Map<string, PeerEntry>();
  private party: PartyRoom | null = null;
  /** Others whose video is loading: the room pauses for them, which is not their doing. */
  private readonly loadingPeers = new Set<string>();
  /** Whoever loaded last resumes the room for everyone, which is not their doing either. */
  private resumeExpectedFrom: string | null = null;
  private clientIgnoringOnTheFly = 0;
  private serverIgnoringOnTheFly = 0;
  private browserRtt = 0;
  private commandSeq = 0;
  /** We were in this room before, and did not hear yet where it is now. */
  private isComingBack: boolean;
  /** Room states are only followed once we know whether anyone else is in the room. */
  private memberListKnown = false;
  /** Whether the room was paused in the last room state we followed or sent. */
  private roomPaused: boolean | null = null;
  /** Our video is loading while the room waits for it. */
  private waitingForLoad = false;
  /** The room was paused for loading, and nobody has played or paused since. */
  private resumeAfterLoad = false;
  private playlistEmpty = false;
  /** A program that may restart the room joined: we hold our place against it. */
  private restart: { by: string; until: number } | null = null;
  /** A room pick arrived; skip seeking to the previous episode's timestamp on the next setFile. */
  private pendingPickUntil: number | null = null;

  constructor(
    settings: SessionSettings,
    private readonly links: SessionLinks,
    private readonly now: () => number,
  ) {
    this.settings = { ...settings };
    this.isComingBack = Boolean(settings.isReturn);
    this.sync = new SyncClient(() => this.settings.username, now);
    this.ping = new PingService(now);
    this.sync.updatePlayer(settings.position, settings.paused);
  }

  hello(): Record<string, unknown> {
    const payload: Record<string, unknown> = {
      username: this.settings.username,
      room: { name: this.settings.room },
      version: '1.2.255',
      realversion: '1.7.3',
      features: {
        sharedPlaylists: false,
        chat: true,
        featureList: true,
        readiness: true,
        managedRooms: false,
        persistentRooms: false,
        uiMode: 'GUI',
      },
    };
    if (this.settings.password) {
      payload.password = crypto
        .createHash('md5')
        .update(this.settings.password, 'utf8')
        .digest('hex');
    }
    return { Hello: payload };
  }

  /** Where our player is and who is in the room, for the active rooms list. */
  status(): MemberStatus {
    const people = [...this.peers.keys()];
    return {
      position: this.sync.getPlayerPosition(),
      paused: this.sync.getPlayerPaused(),
      people: people.length > 0 ? people : [this.settings.username],
    };
  }

  /** The page left: leaves the room and clears local peers. */
  close() {
    this.party?.leave();
    this.party = null;
    this.peers.clear();
    this.loadingPeers.clear();
  }

  // From the Syncplay server

  handleServerMessage(message: Record<string, unknown>) {
    if (message.Hello && typeof message.Hello === 'object' && !Array.isArray(message.Hello))
      this.handleHello(message.Hello as { username?: string; room?: { name?: string } });
    else if (message.List && typeof message.List === 'object' && !Array.isArray(message.List))
      this.handleList(message.List as Record<string, unknown>);
    else if (message.Set && typeof message.Set === 'object' && !Array.isArray(message.Set))
      this.handleSet(message.Set as Record<string, unknown>);
    else if (message.Chat && typeof message.Chat === 'object' && !Array.isArray(message.Chat))
      this.handleChat(message.Chat as { username?: string; message?: string });
    else if (message.State && typeof message.State === 'object' && !Array.isArray(message.State))
      this.handleState(message.State as ServerState);
    else if (message.Error) {
      this.links.toBrowser({ type: 'error', message: formatServerError(message.Error) });
    }
  }

  private handleHello(hello: { username?: string; room?: { name?: string } }) {
    // The server may rename someone whose name is taken
    if (hello.username) this.settings.username = hello.username;
    if (hello.room?.name) this.settings.room = hello.room.name;
    this.party?.leave();
    this.party = this.links.joinParty({
      username: () => this.settings.username,
      status: () => this.status(),
      onEvent: (event) => this.handlePartyEvent(event),
    });
    this.links.toBrowser({
      type: 'connected',
      username: this.settings.username,
      room: this.settings.room,
    });
    if (this.settings.fileName) this.sendFile();
    this.links.toServer({
      Set: { ready: { isReady: this.settings.isReady, manuallyInitiated: false } },
    });
    this.links.toServer({ List: null });
  }

  private handleList(list: Record<string, unknown>) {
    const rooms = list as Record<
      string,
      Record<string, { isReady?: boolean; file?: { name?: string } } | null | undefined>
    >;
    const rawMembers = rooms[this.settings.room];
    const members =
      rawMembers && typeof rawMembers === 'object' && !Array.isArray(rawMembers) ? rawMembers : {};
    this.peers.clear();
    for (const [username, info] of Object.entries(members)) {
      const safeInfo = info && typeof info === 'object' && !Array.isArray(info) ? info : null;
      const readyKnown = typeof safeInfo?.isReady === 'boolean';
      const isReady = Boolean(safeInfo?.isReady);
      this.peers.set(username, {
        peer: {
          username,
          isReady,
          fileName:
            safeInfo?.file && typeof safeInfo.file === 'object' ? safeInfo.file.name : undefined,
        },
        readyKnown,
      });
      if (readyKnown && username === this.settings.username) {
        this.settings.isReady = isReady;
      }
    }
    this.emitPeers();
    if (!this.memberListKnown) {
      this.memberListKnown = true;
      // A new room would start everyone at 0:00; alone, we set where it starts instead
      const others = [...this.peers.keys()].filter((name) => name !== this.settings.username);
      if (others.length === 0) {
        this.sync.startRoom();
        this.sendState(this.sync.localState(), true, undefined, true);
      }
    }
  }

  private handleSet(set: Record<string, unknown>) {
    const users = set.user;
    const ready = set.ready;
    const playlist = set.playlistChange;
    if (
      playlist &&
      typeof playlist === 'object' &&
      !Array.isArray(playlist) &&
      Array.isArray((playlist as { files?: unknown[] }).files)
    ) {
      this.handlePlaylist(((playlist as { files: unknown[] }).files).length === 0);
    }
    if (users && typeof users === 'object' && !Array.isArray(users)) {
      for (const [username, rawDetails] of Object.entries(users as Record<string, unknown>)) {
        if (!rawDetails || typeof rawDetails !== 'object' || Array.isArray(rawDetails)) continue;
        const details = rawDetails as {
          room?: { name?: string };
          event?: { joined?: boolean; left?: boolean; features?: { sharedPlaylists?: boolean } };
          file?: { name?: string };
        };
        const roomName =
          details.room && typeof details.room === 'object' ? details.room.name : undefined;
        const event =
          details.event && typeof details.event === 'object' ? details.event : undefined;
        const file = details.file && typeof details.file === 'object' ? details.file : undefined;
        // The server also announces people in other rooms
        const elsewhere = roomName !== undefined && roomName !== this.settings.room;
        if (elsewhere && !this.peers.has(username)) continue;
        if (event?.left || elsewhere) {
          this.peers.delete(username);
          if (this.restart?.by === username) this.restart = null;
          this.handlePeerLeft(username);
        } else {
          const existing = this.peers.get(username) || {
            peer: { username, isReady: false },
            readyKnown: false,
          };
          if (event?.joined) {
            this.links.toBrowser({ type: 'system', text: `${username} joined` });
            if (this.playlistEmpty && event.features?.sharedPlaylists) {
              this.restart = { by: username, until: this.now() + RESTART_JOIN_WAIT_SEC };
            }
          }
          this.peers.set(username, {
            peer: {
              ...existing.peer,
              fileName: file?.name ?? existing.peer.fileName,
            },
            readyKnown: existing.readyKnown,
          });
        }
      }
      this.emitPeers();
    }
    if (
      ready &&
      typeof ready === 'object' &&
      !Array.isArray(ready) &&
      typeof (ready as { username?: unknown }).username === 'string'
    ) {
      const readyMsg = ready as { username: string; isReady?: boolean };
      const isReady = Boolean(readyMsg.isReady);
      const existing = this.peers.get(readyMsg.username) || {
        peer: { username: readyMsg.username, isReady: false },
        readyKnown: false,
      };
      this.peers.set(readyMsg.username, {
        peer: { ...existing.peer, isReady },
        readyKnown: true,
      });
      if (readyMsg.username === this.settings.username && typeof readyMsg.isReady === 'boolean') {
        this.settings.isReady = isReady;
      }
      this.emitPeers();
      this.enforceReady();
    }
  }

  private handlePlaylist(empty: boolean) {
    if (this.restart && this.playlistEmpty && !empty) {
      this.restart.until = this.now() + RESTART_WAIT_SEC;
    }
    this.playlistEmpty = empty;
  }

  private handleChat(chat: { username?: string; message?: string }) {
    if (typeof chat.message !== 'string' || !chat.message) return;
    const username = typeof chat.username === 'string' && chat.username ? chat.username : 'Guest';
    const identity = this.party?.identityFor(username);
    this.links.toBrowser({
      type: 'chat',
      username,
      message: chat.message,
      avatarUrl: identity?.avatarUrl,
      chatColor: identity?.chatColor,
    });
  }

  /** Ported from the official client's `handleState`. */
  private handleState(state: ServerState) {
    let messageAge = 0;
    let latencyCalculation: number | undefined;
    const ignore = state.ignoringOnTheFly;
    if (ignore?.server !== undefined) {
      this.serverIgnoringOnTheFly = ignore.server;
      this.clientIgnoringOnTheFly = 0;
    } else if (ignore?.client !== undefined && ignore.client === this.clientIgnoringOnTheFly) {
      this.clientIgnoringOnTheFly = 0;
    }
    if (state.ping) {
      latencyCalculation = state.ping.latencyCalculation;
      if (state.ping.clientLatencyCalculation !== undefined) {
        this.ping.receiveMessage(state.ping.clientLatencyCalculation, state.ping.serverRtt ?? 0);
      }
      messageAge = this.ping.getLastForwardDelay();
    }
    const play = state.playstate;
    if (this.restart && this.now() > this.restart.until) this.restart = null;
    if (this.refuseRestart(play, latencyCalculation)) return;
    if (play && play.paused !== undefined && !this.clientIgnoringOnTheFly && this.memberListKnown) {
      const paused = Boolean(play.paused);
      const position = Number(play.position ?? 0);
      const byOther = Boolean(play.setBy) && play.setBy !== this.settings.username;
      if (this.isComingBack) {
        this.isComingBack = false;
        // Everyone lost the room at once, and a new one starts at 0:00: it goes on where we are
        if (!byOther && position < RESTART_BELOW_SEC) {
          this.sync.startRoom();
          const place = this.sync.localState();
          this.roomPaused = place?.paused ?? true;
          this.sendState(place, true, latencyCalculation, true);
          return;
        }
      }
      if (play.doSeek && byOther) this.pendingPickUntil = null;
      const prevRoomPaused = this.roomPaused;
      const pauseFlipped = prevRoomPaused !== null && paused !== prevRoomPaused;
      if (pauseFlipped && byOther) this.resumeAfterLoad = false;
      if (byOther && prevRoomPaused !== null) {
        this.announce(play.setBy as string, pauseFlipped, paused, Boolean(play.doSeek), position);
      }
      this.roomPaused = paused;
      const commands = this.sync.updateGlobalState(
        position,
        paused,
        Boolean(play.doSeek),
        play.setBy ?? null,
        messageAge,
      );
      this.sendCommands(commands);
    }
    const local = this.sync.localState();
    this.sendState(local, false, latencyCalculation, false);
    this.enforceReady();
  }

  /**
   * True for a state that restarts the room: it is not followed, and when the program paused or
   * jumped there, everyone is sent back to where we are. A jump by anyone else is on purpose.
   */
  private refuseRestart(play: ServerState['playstate'], latencyCalculation: number | undefined) {
    if (!this.restart || !play || Number(play.position ?? 0) >= RESTART_BELOW_SEC) return false;
    const byProgram = play.setBy === this.restart.by;
    if (play.doSeek && !byProgram) return false;
    const sendBack =
      byProgram && Boolean(play.paused || play.doSeek) && !this.clientIgnoringOnTheFly;
    if (sendBack) this.roomPaused = this.sync.getPlayerPaused();
    this.sendState(this.sync.localState(), sendBack, latencyCalculation, sendBack);
    return true;
  }

  /** The first person the room waits on before it may play, or null when all are ready. */
  private notReady(): string | null {
    if (!this.settings.isReady) return this.settings.username;
    for (const entry of this.peers.values()) {
      if (entry.peer.username !== this.settings.username && entry.readyKnown && !entry.peer.isReady) {
        return entry.peer.username;
      }
    }
    return null;
  }

  private notReadyText(name: string): string {
    return name === this.settings.username ? "You aren't ready" : `${name} isn't ready`;
  }

  /**
   * A watch party only plays while everyone is ready, whoever pressed Play. Someone in this app
   * pauses the room themselves; for someone on the Syncplay program, those in the app do it.
   */
  private enforceReady() {
    if (this.roomPaused !== false || this.sync.getPlayerPaused()) return;
    const waitingFor = this.notReady();
    if (waitingFor === null) return;
    const theirOwnDoing =
      waitingFor !== this.settings.username && this.party?.identityFor(waitingFor)?.inApp === true;
    if (!theirOwnDoing) this.pauseRoom(this.notReadyText(waitingFor));
  }

  /** Pauses the room on its own, saying why in the chat. */
  private pauseRoom(reason: string) {
    const position = this.sync.getPlayerPosition();
    this.links.toBrowser({ type: 'system', text: `${reason}, paused at ${formatClock(position)}` });
    this.resumeAfterLoad = false;
    this.sync.updatePlayer(position, true);
    this.roomPaused = true;
    this.sendState(this.sync.localState(), false, undefined, true);
    // Our own video steps to the frame the others are told
    this.sendCommands([
      { kind: 'seek', position },
      { kind: 'paused', paused: true },
    ]);
  }

  /** A line in the chat for what someone did. Pauses and resumes for loading are left out. */
  private announce(
    setBy: string,
    pauseFlipped: boolean,
    paused: boolean,
    doSeek: boolean,
    position: number,
  ) {
    let text: string | null = null;
    const waitingFor = this.notReady();
    if (pauseFlipped && paused) {
      if (waitingFor !== null) {
        text = `${this.notReadyText(waitingFor)}, paused at ${formatClock(position)}`;
      } else if (!this.loadingPeers.has(setBy)) {
        text = `${setBy} paused at ${formatClock(position)}`;
      }
    } else if (pauseFlipped) {
      if (setBy !== this.resumeExpectedFrom) text = `${setBy} resumed`;
    } else if (doSeek) {
      text = `${setBy} jumped to ${formatClock(position)}`;
    }
    if (pauseFlipped) this.resumeExpectedFrom = null;
    if (text) this.links.toBrowser({ type: 'system', text });
  }

  /** Like Syncplay's "pause when a user leaves": nobody misses a scene by dropping out. */
  private handlePeerLeft(username: string) {
    this.loadingPeers.delete(username);
    if (this.resumeExpectedFrom === username) this.resumeExpectedFrom = null;
    if (this.roomPaused !== false || this.sync.getPlayerPaused()) {
      this.links.toBrowser({ type: 'system', text: `${username} left` });
      return;
    }
    this.pauseRoom(`${username} left`);
  }

  private handlePartyEvent(event: PartyEvent) {
    if (event.kind === 'picked') {
      const { kind: _kind, syncToRoom, ...pick } = event;
      if (pick.chosen && !syncToRoom) {
        this.pendingPickUntil = this.now() + PICK_SWITCH_GRACE_SEC;
      }
      this.links.toBrowser({ type: 'picked', ...pick, ...(syncToRoom ? { syncToRoom } : {}) });
      return;
    }
    const { username, waiting } = event;
    if (waiting) {
      this.loadingPeers.add(username);
      this.links.toBrowser({ type: 'system', text: `Waiting for ${username} to load` });
    } else {
      const wasLoading = this.loadingPeers.delete(username);
      if (wasLoading && this.peers.has(username)) {
        this.resumeExpectedFrom = username;
      }
    }
  }

  /** Ported from the official client's `sendState`. */
  private sendState(
    local: { position: number; paused: boolean } | null,
    doSeek: boolean,
    latencyCalculation: number | undefined,
    stateChange: boolean,
  ) {
    const state: Record<string, unknown> = {};
    const clientIgnoreIsNotSet =
      this.clientIgnoringOnTheFly === 0 || this.serverIgnoringOnTheFly !== 0;
    if ((clientIgnoreIsNotSet || stateChange) && local) {
      state.playstate = {
        position: local.position,
        paused: local.paused,
        ...(doSeek ? { doSeek } : {}),
      };
    }
    state.ping = {
      ...(latencyCalculation ? { latencyCalculation } : {}),
      clientLatencyCalculation: this.ping.newTimestamp(),
      clientRtt: this.ping.getRtt(),
    };
    if (stateChange) this.clientIgnoringOnTheFly += 1;
    if (this.serverIgnoringOnTheFly || this.clientIgnoringOnTheFly) {
      const ignoring: Record<string, number> = {};
      if (this.serverIgnoringOnTheFly) {
        ignoring.server = this.serverIgnoringOnTheFly;
        this.serverIgnoringOnTheFly = 0;
      }
      if (this.clientIgnoringOnTheFly) ignoring.client = this.clientIgnoringOnTheFly;
      state.ignoringOnTheFly = ignoring;
    }
    this.links.toServer({ State: state });
  }

  private sendCommands(commands: PlayerCommand[]) {
    if (commands.length === 0) return;
    const command: Record<string, unknown> = { type: 'command', seq: ++this.commandSeq };
    for (const c of commands) {
      if (c.kind === 'seek') command.seek = c.position;
      else if (c.kind === 'paused') command.paused = c.paused;
      else command.rate = c.rate;
    }
    // A playing player moves on while the command travels to it
    const willPlay =
      command.paused === false || (command.paused === undefined && !this.sync.getPlayerPaused());
    if (typeof command.seek === 'number' && willPlay) {
      command.seek = (command.seek as number) + (this.browserRtt / 2) * this.sync.getPlayerRate();
    }
    this.links.toBrowser(command);
  }

  private emitPeers() {
    const peers = Array.from(this.peers.values(), ({ peer }) => {
      const identity = this.party?.identityFor(peer.username);
      return {
        ...peer,
        avatarUrl: identity?.avatarUrl,
        chatColor: identity?.chatColor,
        inApp: Boolean(identity?.inApp),
      };
    });
    this.links.toBrowser({ type: 'peers', peers });
  }

  private sendFile() {
    this.links.toServer({
      Set: { file: { name: this.settings.fileName, duration: this.settings.durationSec, size: 0 } },
    });
  }

  // From the browser

  /** The player's regular report. Reports older than the last command or during an in-flight action are skipped. */
  playerReport(position: number, paused: boolean, seq: number) {
    if (seq < this.commandSeq || this.clientIgnoringOnTheFly > 0) return;
    this.sync.updatePlayer(this.reportedNow(position, paused), paused);
  }

  /** The person played, paused or jumped: the room follows them. */
  playerAction(position: number, paused: boolean, seeked: boolean) {
    const prevRoomPaused = this.roomPaused;
    const pauseFlipped = prevRoomPaused !== null && paused !== prevRoomPaused;
    this.moveRoom(position, paused, seeked);
    // The chat reads the same for everyone, the person who did it included
    this.announce(this.settings.username, pauseFlipped, paused, seeked, position);
  }

  private moveRoom(position: number, paused: boolean, seeked: boolean) {
    this.resumeAfterLoad = false;
    const now = this.reportedNow(position, paused);
    this.sync.updatePlayer(now, paused);
    this.roomPaused = paused;
    this.sendState(this.sync.localState() ?? { position: now, paused }, seeked, undefined, true);
  }

  /**
   * The video has been stuck loading for a while. The room pauses until it plays again, unless
   * nobody else is here or it was paused anyway.
   */
  playerStalled(position: number) {
    if (this.waitingForLoad || !this.hasCompany()) return;
    const playing = !this.sync.getPlayerPaused();
    // Paused for someone else's loading: whoever loads last resumes
    if (!playing && !this.party?.someoneElseWaiting()) return;
    this.waitingForLoad = true;
    this.party?.setWaiting(true);
    this.links.toBrowser({ type: 'system', text: `Waiting for ${this.settings.username} to load` });
    if (playing) {
      this.moveRoom(position, true, false);
      this.sendCommands([{ kind: 'paused', paused: true }]);
    }
    this.resumeAfterLoad = true;
  }

  /** The video can play again: the room resumes once nobody is loading any more. */
  playerLoaded() {
    if (!this.waitingForLoad) return;
    this.waitingForLoad = false;
    this.party?.setWaiting(false);
    const resume =
      this.resumeAfterLoad && !this.party?.someoneElseWaiting() && this.notReady() === null;
    this.resumeAfterLoad = false;
    if (!resume) return;
    this.sync.updatePlayer(this.sync.getPlayerPosition(), false);
    this.roomPaused = false;
    this.sendState(this.sync.localState(), false, undefined, true);
    this.sendCommands([{ kind: 'paused', paused: false }]);
  }

  /** The person picked another episode or title: the others on this server can follow. */
  pick(choice: WatchChoice) {
    this.party?.pick(choice);
  }

  setReady(isReady: boolean) {
    this.settings.isReady = isReady;
    this.links.toServer({ Set: { ready: { isReady, manuallyInitiated: true } } });
    this.enforceReady();
  }

  setFile(fileName: string, durationSec: number) {
    const fileChanged = fileName !== this.settings.fileName;
    this.settings.fileName = fileName;
    this.settings.durationSec = durationSec;
    this.sendFile();
    const switchingPick = this.pendingPickUntil !== null && this.now() <= this.pendingPickUntil;
    this.pendingPickUntil = null;
    const roomPaused = this.roomPaused;
    if (fileChanged && !switchingPick && roomPaused !== null && this.clientIgnoringOnTheFly === 0) {
      const position = this.sync.getGlobalPosition();
      this.sync.updatePlayer(position, roomPaused);
      this.sendCommands([
        { kind: 'seek', position },
        { kind: 'paused', paused: roomPaused },
      ]);
    }
  }

  chat(message: string) {
    this.links.toServer({ Chat: message });
  }

  pingBrowser() {
    this.links.toBrowser({ type: 'ping', t: this.now() });
  }

  pongFromBrowser(sentAt: number) {
    const rtt = this.now() - sentAt;
    if (!(rtt >= 0)) return;
    this.browserRtt = this.browserRtt
      ? this.browserRtt * BROWSER_RTT_WEIGHT + rtt * (1 - BROWSER_RTT_WEIGHT)
      : rtt;
  }

  private hasCompany(): boolean {
    return [...this.peers.keys()].some((name) => name !== this.settings.username);
  }

  /** Where a playing player is now, given that its report took half a round trip to arrive. */
  private reportedNow(position: number, paused: boolean): number {
    return paused ? position : position + (this.browserRtt / 2) * this.sync.getPlayerRate();
  }
}
