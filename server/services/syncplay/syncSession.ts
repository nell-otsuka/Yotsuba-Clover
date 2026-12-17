import crypto from 'node:crypto';
import { ChatNames } from '../chatNames.js';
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

/** Turns a Syncplay server Error object into a clear message for the user. */
function formatServerError(raw: unknown): string {
  const msg =
    raw && typeof raw === 'object' && typeof (raw as { message?: unknown }).message === 'string'
      ? (raw as { message: string }).message.trim()
      : '';
  if (/wrong password/i.test(msg)) return 'Wrong server password.';
  if (/password/i.test(msg)) return 'This server requires a password.';
  if (msg.length > 0 && msg.length <= 140) return msg;
  return 'The room refused the connection.';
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
export class SyncSession {
  readonly settings: SessionSettings;
  private readonly sync: SyncClient;
  private readonly ping: PingService;
  private readonly peers = new Map<string, SyncplayPeer>();
  private readonly party: PartyRoom;
  /** Others who said they are not ready. Whoever has not said yet is not counted. */
  private readonly unready = new Set<string>();
  /** Others whose video is loading: the room pauses for them, which is not their doing. */
  private readonly loadingPeers = new Set<string>();
  /** Whoever loaded last resumes the room for everyone, which is not their doing either. */
  private resumeExpectedFrom: string | null = null;
  private clientIgnoringOnTheFly = 0;
  private serverIgnoringOnTheFly = 0;
  private browserRtt = 0;
  private playerRate = 1;
  private commandSeq = 0;
  /** Room states are only followed once we know whether anyone else is in the room. */
  private memberListKnown = false;
  /** Whether the room was paused in the last room state we followed. */
  private roomPaused: boolean | null = null;
  /** Our video is loading while the room waits for it. */
  private waitingForLoad = false;
  /** The room was paused for loading, and nobody has played or paused since. */
  private resumeAfterLoad = false;
  private playlistEmpty = false;
  /** A program that may restart the room joined: we hold our place against it. */
  private restart: { by: string; until: number } | null = null;

  constructor(
    settings: SessionSettings,
    private readonly links: SessionLinks,
    private readonly now: () => number,
    private readonly names: ChatNames,
    private readonly userId: string,
  ) {
    this.settings = { ...settings };
    this.sync = new SyncClient(() => this.settings.username, now);
    this.ping = new PingService(now);
    this.sync.updatePlayer(settings.position, settings.paused);
    this.names.claim(this.settings.username, this.userId);
    this.party = links.joinParty({
      username: () => this.settings.username,
      status: () => this.status(),
      onEvent: (event) => this.handlePartyEvent(event),
    });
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

  /** The page left: frees the chat name. */
  close() {
    this.names.release(this.settings.username, this.userId);
    this.party.leave();
    this.peers.clear();
  }

  // From the Syncplay server

  handleServerMessage(message: Record<string, unknown>) {
    if (message.Hello)
      this.handleHello(message.Hello as { username?: string; room?: { name?: string } });
    else if (message.List) this.handleList(message.List as Record<string, unknown>);
    else if (message.Set) this.handleSet(message.Set as Record<string, unknown>);
    else if (message.Chat) this.handleChat(message.Chat as { username?: string; message?: string });
    else if (message.State) this.handleState(message.State as ServerState);
    else if (message.Error) {
      this.links.toBrowser({ type: 'error', message: formatServerError(message.Error) });
    }
  }

  private handleHello(hello: { username?: string; room?: { name?: string } }) {
    // The server may rename someone whose name is taken
    if (hello.username && hello.username !== this.settings.username) {
      this.names.release(this.settings.username, this.userId);
      this.settings.username = hello.username;
      this.names.claim(this.settings.username, this.userId);
    }
    if (hello.room?.name) this.settings.room = hello.room.name;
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
      Record<string, { isReady?: boolean; file?: { name?: string } }>
    >;
    const members = rooms[this.settings.room] || {};
    this.peers.clear();
    this.unready.clear();
    for (const [username, info] of Object.entries(members)) {
      if (info?.isReady === false) this.unready.add(username);
      this.peers.set(username, {
        username,
        isReady: Boolean(info?.isReady),
        fileName: info?.file?.name,
      });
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
    const users = set.user as
      | Record<
          string,
          {
            room?: { name?: string };
            event?: { joined?: boolean; left?: boolean; features?: { sharedPlaylists?: boolean } };
            file?: { name?: string };
          }
        >
      | undefined;
    const ready = set.ready as { username?: string; isReady?: boolean } | undefined;
    const playlist = set.playlistChange as { user?: string; files?: unknown[] } | undefined;
    if (playlist?.files) this.handlePlaylist(playlist.files.length === 0);
    if (users) {
      for (const [username, details] of Object.entries(users)) {
        // The server also announces people in other rooms
        const elsewhere =
          details.room?.name !== undefined && details.room.name !== this.settings.room;
        if (elsewhere && !this.peers.has(username)) continue;
        if (details.event?.left || elsewhere) {
          this.peers.delete(username);
          this.unready.delete(username);
          if (this.restart?.by === username) this.restart = null;
          this.handlePeerLeft(username);
        } else {
          const existing = this.peers.get(username) || { username, isReady: false };
          if (details.event?.joined) {
            this.links.toBrowser({ type: 'system', text: `${username} joined` });
            if (this.playlistEmpty && details.event.features?.sharedPlaylists) {
              this.restart = { by: username, until: Infinity };
            }
          }
          this.peers.set(username, {
            ...existing,
            fileName: details.file?.name ?? existing.fileName,
          });
        }
      }
      this.emitPeers();
    }
    if (ready?.username) {
      const existing = this.peers.get(ready.username) || {
        username: ready.username,
        isReady: false,
      };
      this.peers.set(ready.username, { ...existing, isReady: Boolean(ready.isReady) });
      if (ready.isReady === false) this.unready.add(ready.username);
      else this.unready.delete(ready.username);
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
    if (!chat.message) return;
    const username = chat.username || 'Guest';
    this.links.toBrowser({
      type: 'chat',
      username,
      message: chat.message,
      avatarUrl: this.names.avatarFor(username),
      chatColor: this.names.colorFor(username),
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
      const pauseFlipped = this.roomPaused !== null && paused !== this.roomPaused;
      if (pauseFlipped && byOther) this.resumeAfterLoad = false;
      if (byOther && this.roomPaused !== null) {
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
    return [...this.unready].find((name) => name !== this.settings.username) ?? null;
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
      waitingFor !== this.settings.username && this.names.avatarFor(waitingFor) !== undefined;
    if (!theirOwnDoing) this.pauseRoom(this.notReadyText(waitingFor));
  }

  /** Pauses the room on its own, saying why in the chat. */
  private pauseRoom(reason: string) {
    const position = this.sync.getPlayerPosition();
    this.links.toBrowser({ type: 'system', text: `${reason}, paused at ${formatClock(position)}` });
    this.resumeAfterLoad = false;
    this.roomPaused = true;
    this.sync.updatePlayer(position, true);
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
    if (this.roomPaused !== false || this.sync.getPlayerPaused()) {
      this.links.toBrowser({ type: 'system', text: `${username} left` });
      return;
    }
    this.pauseRoom(`${username} left`);
  }

  private handlePartyEvent(event: PartyEvent) {
    if (event.kind === 'picked') {
      const { kind: _kind, ...pick } = event;
      this.links.toBrowser({ type: 'picked', ...pick });
      return;
    }
    const { username, waiting } = event;
    if (waiting) {
      this.loadingPeers.add(username);
      this.links.toBrowser({ type: 'system', text: `Waiting for ${username} to load` });
    } else {
      this.loadingPeers.delete(username);
      this.resumeExpectedFrom = username;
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
      else {
        command.rate = c.rate;
        this.playerRate = c.rate;
      }
    }
    // A playing player moves on while the command travels to it
    const willPlay =
      command.paused === false || (command.paused === undefined && !this.sync.getPlayerPaused());
    if (typeof command.seek === 'number' && willPlay) {
      command.seek = (command.seek as number) + (this.browserRtt / 2) * this.playerRate;
    }
    this.links.toBrowser(command);
  }

  private emitPeers() {
    const peers = Array.from(this.peers.values(), (peer) => {
      const avatarUrl = this.names.avatarFor(peer.username);
      const chatColor = this.names.colorFor(peer.username);
      return { ...peer, avatarUrl, chatColor, inApp: Boolean(avatarUrl) };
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
    const pauseFlipped = this.roomPaused !== null && paused !== this.roomPaused;
    this.moveRoom(position, paused, seeked);
    // The chat reads the same for everyone, the person who did it included
    this.announce(this.settings.username, pauseFlipped, paused, seeked, position);
  }

  private moveRoom(position: number, paused: boolean, seeked: boolean) {
    this.resumeAfterLoad = false;
    this.roomPaused = paused;
    const now = this.reportedNow(position, paused);
    this.sync.updatePlayer(now, paused);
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
    if (!playing && !this.party.someoneElseWaiting()) return;
    this.waitingForLoad = true;
    this.party.setWaiting(true);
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
    this.party.setWaiting(false);
    const resume =
      this.resumeAfterLoad && !this.party.someoneElseWaiting() && this.notReady() === null;
    this.resumeAfterLoad = false;
    if (!resume) return;
    this.roomPaused = false;
    this.sync.updatePlayer(this.sync.getPlayerPosition(), false);
    this.sendState(this.sync.localState(), false, undefined, true);
    this.sendCommands([{ kind: 'paused', paused: false }]);
  }

  /** The person picked another episode or title: the others on this server can follow. */
  pick(choice: WatchChoice) {
    this.party.pick(choice);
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
    if (fileChanged && this.roomPaused !== null && this.clientIgnoringOnTheFly === 0) {
      const position = this.sync.getGlobalPosition();
      this.sync.updatePlayer(position, this.roomPaused);
      this.sendCommands([
        { kind: 'seek', position },
        { kind: 'paused', paused: this.roomPaused },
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
    return paused ? position : position + (this.browserRtt / 2) * this.playerRate;
  }
}
