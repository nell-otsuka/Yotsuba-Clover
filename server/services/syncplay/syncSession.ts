import type { MemberStatus, PartyMember, PartyRoom, WatchChoice } from './partyBoard.js';
import { PingService } from './pingService.js';
import { PlayerCommand, SyncClient } from './syncClient.js';
import {
  buildBrowserCommandPayload,
  buildHelloMessage,
  buildStatePayload,
  formatAnnouncement,
  formatClock,
  formatServerError,
  isPlainObject,
  parseServerList,
  parseSetPlaylistEmpty,
  parseSetReady,
  ParsedSetUser,
  parseSetUsers,
  ServerState,
} from './syncProtocol.js';
import { SyncplayPeer, SyncRoomPeers } from './syncRoomPeers.js';

export type { SyncplayPeer };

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

const BROWSER_RTT_WEIGHT = 0.8;
const RESTART_BELOW_SEC = 5;
const RESTART_WAIT_SEC = 15;
const RESTART_JOIN_WAIT_SEC = 10;
const PICK_SWITCH_GRACE_SEC = 15;

/**
 * One person in a watch party, between their browser and the Syncplay server. Speaks the
 * Syncplay client protocol, tracks room state, and turns room updates into browser commands.
 */
export class SyncSession {
  readonly settings: SessionSettings;
  private readonly sync: SyncClient;
  private readonly ping: PingService;
  private readonly roomPeers: SyncRoomPeers;
  private clientIgnoringOnTheFly = 0;
  private serverIgnoringOnTheFly = 0;
  private browserRtt = 0;
  private commandSeq = 0;
  private isComingBack: boolean;
  private memberListKnown = false;
  private roomPaused: boolean | null = null;
  private waitingForLoad = false;
  private resumeAfterLoad = false;
  private playlistEmpty = false;
  private restart: { by: string; until: number } | null = null;
  private pendingPickUntil: number | null = null;

  constructor(
    settings: SessionSettings,
    private readonly links: SessionLinks,
    private readonly now: () => number
  ) {
    this.settings = { ...settings };
    this.isComingBack = Boolean(settings.isReturn);
    this.sync = new SyncClient(() => this.settings.username, now);
    this.ping = new PingService(now);
    this.roomPeers = new SyncRoomPeers(this.settings, {
      onPeerJoined: (user) => this.handlePeerJoined(user),
      onPeerLeft: (username) => this.handlePeerLeft(username),
      onPickGrace: () => (this.pendingPickUntil = this.now() + PICK_SWITCH_GRACE_SEC),
      onReadyChanged: () => this.enforceReady(),
      toBrowser: (msg) => this.links.toBrowser(msg),
    });
    this.sync.updatePlayer(settings.position, settings.paused);
  }

  hello(): Record<string, unknown> {
    return buildHelloMessage(this.settings);
  }

  private handlePeerJoined({ username, sharedPlaylists }: ParsedSetUser) {
    this.links.toBrowser({ type: 'system', text: `${username} joined` });
    // The Syncplay program can put a room without a playlist back to its start
    if (this.playlistEmpty && sharedPlaylists) {
      this.restart = { by: username, until: this.now() + RESTART_JOIN_WAIT_SEC };
    }
  }

  private handlePeerLeft(username: string) {
    if (this.restart?.by === username) this.restart = null;
    if (this.roomPaused !== false || this.sync.getPlayerPaused()) {
      this.links.toBrowser({ type: 'system', text: `${username} left` });
      return;
    }
    this.pauseRoom(`${username} left`);
  }

  status(): MemberStatus {
    const people = this.roomPeers.names();
    return {
      position: this.sync.getPlayerPosition(),
      paused: this.sync.getPlayerPaused(),
      people: people.length > 0 ? people : [this.settings.username],
    };
  }

  close() {
    this.roomPeers.clear();
  }

  handleServerMessage(message: Record<string, unknown>) {
    if (isPlainObject(message.Hello)) return this.handleHello(message.Hello);
    if (isPlainObject(message.List)) return this.handleList(message.List);
    if (isPlainObject(message.Set)) return this.handleSet(message.Set);
    if (isPlainObject(message.Chat)) return this.handleChat(message.Chat as { username?: string; message?: string });
    if (isPlainObject(message.State)) return this.handleState(message.State as ServerState);
    if (message.Error) this.links.toBrowser({ type: 'error', message: formatServerError(message.Error) });
  }

  private handleHello(hello: Record<string, unknown>) {
    const room = isPlainObject(hello.room) ? hello.room.name : undefined;
    if (typeof hello.username === 'string' && hello.username) this.settings.username = hello.username;
    if (typeof room === 'string' && room) this.settings.room = room;
    this.roomPeers.setParty(
      this.links.joinParty({
        username: () => this.settings.username,
        status: () => this.status(),
        onEvent: (event) => this.roomPeers.handlePartyEvent(event),
      })
    );
    this.links.toBrowser({ type: 'connected', username: this.settings.username, room: this.settings.room });
    if (this.settings.fileName) this.sendFile();
    this.links.toServer({ Set: { ready: { isReady: this.settings.isReady, manuallyInitiated: false } } });
    this.links.toServer({ List: null });
  }

  private handleList(list: Record<string, unknown>) {
    this.roomPeers.replaceFromList(parseServerList(list, this.settings.room));
    if (this.memberListKnown) return;
    this.memberListKnown = true;
    if (!this.roomPeers.hasCompany()) {
      this.sync.startRoom();
      this.sendState(this.sync.localState(), true, undefined, true);
    }
  }

  private handleSet(set: Record<string, unknown>) {
    const empty = parseSetPlaylistEmpty(set);
    if (empty !== null) {
      if (this.restart && this.playlistEmpty && !empty) {
        this.restart.until = this.now() + RESTART_WAIT_SEC;
      }
      this.playlistEmpty = empty;
    }
    const users = parseSetUsers(set);
    if (users) this.roomPeers.applySetUsers(users);
    const ready = parseSetReady(set);
    if (ready) this.roomPeers.applySetReady(ready);
  }

  private handleChat(chat: { username?: string; message?: string }) {
    if (typeof chat.message !== 'string' || !chat.message) return;
    const username = typeof chat.username === 'string' && chat.username ? chat.username : 'Guest';
    const identity = this.roomPeers.identityFor(username);
    this.links.toBrowser({ type: 'chat', username, message: chat.message, avatarUrl: identity?.avatarUrl, chatColor: identity?.chatColor });
  }

  private handleState(state: ServerState) {
    const { messageAge, latencyCalculation } = this.applyStateHeaders(state);
    if (this.restart && this.now() > this.restart.until) this.restart = null;
    if (this.refuseRestart(state.playstate, latencyCalculation)) return;
    if (this.applyPlayState(state.playstate, messageAge, latencyCalculation)) return;
    this.sendState(this.sync.localState(), false, latencyCalculation, false);
    this.enforceReady();
  }

  private applyStateHeaders(state: ServerState): { messageAge: number; latencyCalculation?: number } {
    const ignore = state.ignoringOnTheFly;
    if (ignore?.server !== undefined) {
      this.serverIgnoringOnTheFly = ignore.server;
      this.clientIgnoringOnTheFly = 0;
    } else if (ignore?.client !== undefined && ignore.client === this.clientIgnoringOnTheFly) {
      this.clientIgnoringOnTheFly = 0;
    }
    if (!state.ping) return { messageAge: 0 };
    if (state.ping.clientLatencyCalculation !== undefined) {
      this.ping.receiveMessage(state.ping.clientLatencyCalculation, state.ping.serverRtt ?? 0);
    }
    return { messageAge: this.ping.getLastForwardDelay(), latencyCalculation: state.ping.latencyCalculation };
  }

  private maybeHandleReturn(byOther: boolean, position: number, latencyCalculation: number | undefined): boolean {
    if (!this.isComingBack) return false;
    this.isComingBack = false;
    if (byOther || position >= RESTART_BELOW_SEC) return false;
    this.sync.startRoom();
    const place = this.sync.localState();
    this.roomPaused = place?.paused ?? true;
    this.sendState(place, true, latencyCalculation, true);
    return true;
  }

  private canApplyPlayState(play: ServerState['playstate']): play is NonNullable<ServerState['playstate']> {
    return Boolean(play && play.paused !== undefined && !this.clientIgnoringOnTheFly && this.memberListKnown);
  }

  private applyPlayState(play: ServerState['playstate'], messageAge: number, latencyCalculation: number | undefined): boolean {
    if (!this.canApplyPlayState(play)) return false;
    const paused = Boolean(play.paused);
    const position = Number(play.position ?? 0);
    const doSeek = Boolean(play.doSeek);
    const setBy = play.setBy ?? null;
    const byOther = setBy !== null && setBy !== this.settings.username;
    if (this.maybeHandleReturn(byOther, position, latencyCalculation)) return true;
    if (doSeek && byOther) this.pendingPickUntil = null;
    const pauseFlipped = this.roomPaused !== null && paused !== this.roomPaused;
    if (pauseFlipped && byOther) this.resumeAfterLoad = false;
    if (byOther && this.roomPaused !== null) this.announce(setBy, pauseFlipped, paused, doSeek, position);
    this.roomPaused = paused;
    this.sendCommands(this.sync.updateGlobalState(position, paused, doSeek, setBy, messageAge));
    return false;
  }

  private refuseRestart(play: ServerState['playstate'], latencyCalculation: number | undefined) {
    if (!this.restart || !play || Number(play.position ?? 0) >= RESTART_BELOW_SEC) return false;
    const byProgram = play.setBy === this.restart.by;
    if (play.doSeek && !byProgram) return false;
    const sendBack = byProgram && Boolean(play.paused || play.doSeek) && !this.clientIgnoringOnTheFly;
    if (sendBack) this.roomPaused = this.sync.getPlayerPaused();
    this.sendState(this.sync.localState(), sendBack, latencyCalculation, sendBack);
    return true;
  }

  private enforceReady() {
    if (this.roomPaused !== false || this.sync.getPlayerPaused()) return;
    const waitingFor = this.roomPeers.notReady();
    if (waitingFor === null) return;
    const theirOwnDoing =
      waitingFor !== this.settings.username && this.roomPeers.identityFor(waitingFor)?.inApp === true;
    if (!theirOwnDoing) this.pauseRoom(this.roomPeers.notReadyText(waitingFor));
  }

  private pauseRoom(reason: string) {
    const position = this.sync.getPlayerPosition();
    this.links.toBrowser({ type: 'system', text: `${reason}, paused at ${formatClock(position)}` });
    this.resumeAfterLoad = false;
    this.sync.updatePlayer(position, true);
    this.roomPaused = true;
    this.sendState(this.sync.localState(), false, undefined, true);
    this.sendCommands([{ kind: 'seek', position }, { kind: 'paused', paused: true }]);
  }

  private sendState(local: { position: number; paused: boolean } | null, doSeek: boolean, latencyCalculation: number | undefined, stateChange: boolean) {
    if (stateChange) this.clientIgnoringOnTheFly += 1;
    const payload = buildStatePayload({
      local, doSeek, latencyCalculation, stateChange,
      clientIgnoringOnTheFly: this.clientIgnoringOnTheFly, serverIgnoringOnTheFly: this.serverIgnoringOnTheFly,
      clientLatencyCalculation: this.ping.newTimestamp(), clientRtt: this.ping.getRtt(),
    });
    this.serverIgnoringOnTheFly = 0;
    this.links.toServer({ State: payload });
  }

  private announce(setBy: string, pauseFlipped: boolean, paused: boolean, doSeek: boolean, position: number) {
    const waitingFor = this.roomPeers.notReady();
    const isExpectedResume = this.roomPeers.consumeExpectedResume(setBy, pauseFlipped);
    const text = formatAnnouncement({
      setBy, pauseFlipped, paused, doSeek, position,
      notReadyReason: waitingFor !== null ? this.roomPeers.notReadyText(waitingFor) : null,
      isLoadingPeer: this.roomPeers.isLoadingPeer(setBy), isExpectedResume,
    });
    if (text) this.links.toBrowser({ type: 'system', text });
  }

  private sendCommands(commands: PlayerCommand[]) {
    if (commands.length === 0) return;
    this.links.toBrowser(
      buildBrowserCommandPayload(commands, ++this.commandSeq, this.sync.getPlayerPaused(), this.browserRtt, this.sync.getPlayerRate())
    );
  }

  private sendFile() {
    this.links.toServer({ Set: { file: { name: this.settings.fileName, duration: this.settings.durationSec, size: 0 } } });
  }

  playerReport(position: number, paused: boolean, seq: number) {
    if (seq < this.commandSeq || this.clientIgnoringOnTheFly > 0) return;
    this.sync.updatePlayer(this.reportedNow(position, paused), paused);
  }

  playerAction(position: number, paused: boolean, seeked: boolean) {
    const pauseFlipped = this.roomPaused !== null && paused !== this.roomPaused;
    this.moveRoom(position, paused, seeked);
    this.announce(this.settings.username, pauseFlipped, paused, seeked, position);
  }

  private moveRoom(position: number, paused: boolean, seeked: boolean) {
    this.resumeAfterLoad = false;
    const now = this.reportedNow(position, paused);
    this.sync.updatePlayer(now, paused);
    this.roomPaused = paused;
    this.sendState(this.sync.localState() ?? { position: now, paused }, seeked, undefined, true);
  }

  playerStalled(position: number) {
    if (this.waitingForLoad || !this.roomPeers.hasCompany()) return;
    const playing = !this.sync.getPlayerPaused();
    if (!playing && !this.roomPeers.someoneElseWaiting()) return;
    this.waitingForLoad = true;
    this.roomPeers.setWaiting(true);
    this.links.toBrowser({ type: 'system', text: `Waiting for ${this.settings.username} to load` });
    if (playing) {
      this.moveRoom(position, true, false);
      this.sendCommands([{ kind: 'paused', paused: true }]);
    }
    this.resumeAfterLoad = true;
  }

  playerLoaded() {
    if (!this.waitingForLoad) return;
    this.waitingForLoad = false;
    this.roomPeers.setWaiting(false);
    const resume = this.resumeAfterLoad && !this.roomPeers.someoneElseWaiting() && this.roomPeers.notReady() === null;
    this.resumeAfterLoad = false;
    if (!resume) return;
    this.sync.updatePlayer(this.sync.getPlayerPosition(), false);
    this.roomPaused = false;
    this.sendState(this.sync.localState(), false, undefined, true);
    this.sendCommands([{ kind: 'paused', paused: false }]);
  }

  setReady(isReady: boolean) { this.settings.isReady = isReady; this.links.toServer({ Set: { ready: { isReady, manuallyInitiated: true } } }); this.enforceReady(); }
  chat(message: string) { this.links.toServer({ Chat: message }); }
  pingBrowser() { this.links.toBrowser({ type: 'ping', t: this.now() }); }
  pick(choice: WatchChoice) { this.roomPeers.pick(choice); }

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
      this.sendCommands([{ kind: 'seek', position }, { kind: 'paused', paused: roomPaused }]);
    }
  }

  pongFromBrowser(sentAt: number) {
    const rtt = this.now() - sentAt;
    if (!(rtt >= 0)) return;
    this.browserRtt = this.browserRtt ? this.browserRtt * BROWSER_RTT_WEIGHT + rtt * (1 - BROWSER_RTT_WEIGHT) : rtt;
  }

  private reportedNow(position: number, paused: boolean): number {
    return paused ? position : position + (this.browserRtt / 2) * this.sync.getPlayerRate();
  }
}
