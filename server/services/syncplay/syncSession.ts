import { ChatNames } from '../chatNames.js';
import { PartyRoom } from './partyBoard.js';
import { PingService } from './pingService.js';
import { PlayerCommand, SyncClient } from './syncClient.js';

export interface SyncplayPeer {
  username: string;
  isReady: boolean;
  fileName?: string;
  avatarUrl?: string;
}

export interface SessionSettings {
  username: string;
  room: string;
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
  party: PartyRoom;
}

/** Weight of the old value in the browser round trip average. */
const BROWSER_RTT_WEIGHT = 0.8;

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
  }

  hello(): Record<string, unknown> {
    return {
      Hello: {
        username: this.settings.username,
        room: { name: this.settings.room },
        version: '1.7.3',
        features: {
          sharedPlaylists: false,
          chat: true,
          featureList: true,
          readiness: true,
          managedRooms: false,
        },
      },
    };
  }

  /** The page left: frees the chat name. */
  close() {
    this.names.release(this.settings.username, this.userId);
    this.links.party.leave();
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
    else if (message.Error)
      this.links.toBrowser({ type: 'error', message: 'The room refused the connection.' });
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
    for (const [username, info] of Object.entries(members)) {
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
            event?: { joined?: boolean; left?: boolean };
            file?: { name?: string };
          }
        >
      | undefined;
    const ready = set.ready as { username?: string; isReady?: boolean } | undefined;
    if (users) {
      for (const [username, details] of Object.entries(users)) {
        // The server also announces people in other rooms
        const elsewhere =
          details.room?.name !== undefined && details.room.name !== this.settings.room;
        if (elsewhere && !this.peers.has(username)) continue;
        if (details.event?.left || elsewhere) {
          this.peers.delete(username);
          this.links.toBrowser({ type: 'system', text: `${username} left the room` });
        } else {
          const existing = this.peers.get(username) || { username, isReady: false };
          if (details.event?.joined) {
            this.links.toBrowser({ type: 'system', text: `${username} joined the room` });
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
      this.emitPeers();
    }
  }

  private handleChat(chat: { username?: string; message?: string }) {
    if (!chat.message) return;
    const username = chat.username || 'Guest';
    this.links.toBrowser({
      type: 'chat',
      username,
      message: chat.message,
      avatarUrl: this.names.avatarFor(username),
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
    if (play && play.paused !== undefined && !this.clientIgnoringOnTheFly && this.memberListKnown) {
      const paused = Boolean(play.paused);
      if (
        this.roomPaused !== null &&
        paused !== this.roomPaused &&
        play.setBy !== this.settings.username
      ) {
        this.resumeAfterLoad = false;
      }
      this.roomPaused = paused;
      const commands = this.sync.updateGlobalState(
        Number(play.position ?? 0),
        paused,
        Boolean(play.doSeek),
        play.setBy ?? null,
        messageAge,
      );
      this.sendCommands(commands);
    }
    const local = this.sync.localState();
    this.sendState(local, false, latencyCalculation, false);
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
    if (clientIgnoreIsNotSet && local) {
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
    const peers = Array.from(this.peers.values(), (peer) => ({
      ...peer,
      avatarUrl: this.names.avatarFor(peer.username),
    }));
    this.links.toBrowser({ type: 'peers', peers });
  }

  private sendFile() {
    this.links.toServer({
      Set: { file: { name: this.settings.fileName, duration: this.settings.durationSec, size: 0 } },
    });
  }

  // From the browser

  /** The player's regular report. Reports older than the last command are skipped. */
  playerReport(position: number, paused: boolean, seq: number) {
    if (seq < this.commandSeq) return;
    this.sync.updatePlayer(this.reportedNow(position, paused), paused);
  }

  /** The person played, paused or jumped: the room follows them. */
  playerAction(position: number, paused: boolean, seeked: boolean) {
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
    if (!playing && !this.links.party.someoneElseWaiting()) return;
    this.waitingForLoad = true;
    this.links.party.setWaiting(true);
    this.links.party.tell(`Waiting for ${this.settings.username} to load`);
    if (playing) {
      this.playerAction(position, true, false);
      this.sendCommands([{ kind: 'paused', paused: true }]);
    }
    this.resumeAfterLoad = true;
  }

  /** The video can play again: the room resumes once nobody is loading any more. */
  playerLoaded() {
    if (!this.waitingForLoad) return;
    this.waitingForLoad = false;
    this.links.party.setWaiting(false);
    const resume = this.resumeAfterLoad && !this.links.party.someoneElseWaiting();
    this.resumeAfterLoad = false;
    if (!resume) return;
    this.roomPaused = false;
    this.sync.updatePlayer(this.sync.getPlayerPosition(), false);
    this.sendState(this.sync.localState(), false, undefined, true);
    this.sendCommands([{ kind: 'paused', paused: false }]);
  }

  setReady(isReady: boolean) {
    this.settings.isReady = isReady;
    this.links.toServer({ Set: { ready: { isReady, manuallyInitiated: true } } });
  }

  setFile(fileName: string, durationSec: number) {
    this.settings.fileName = fileName;
    this.settings.durationSec = durationSec;
    this.sendFile();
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
