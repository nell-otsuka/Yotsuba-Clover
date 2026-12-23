import { PartyBoard } from '../../services/syncplay/partyBoard.js';
import { PingService } from '../../services/syncplay/pingService.js';
import { SyncSession } from '../../services/syncplay/syncSession.js';

/**
 * A watch party in simulated time: the room logic of the official Syncplay server (ported
 * from its `Room`, `Watcher` and server protocol), network delays, and browser players that
 * play, stall and follow commands like the real page. Times are in seconds.
 */

const STEP = 0.02;
const SERVER_STATE_INTERVAL = 1;
const REPORT_INTERVAL = 0.5;
const BROWSER_PING_INTERVAL = 2;
/** How long the page lets a stall last before it tells the room, as in useSyncplay. */
const STALL_NOTICE = 1;

type Message = Record<string, unknown>;

class Clock {
  time = 1_000;
  private queue: { at: number; order: number; run: () => void }[] = [];
  private order = 0;
  now = () => this.time;

  after(delay: number, run: () => void) {
    this.queue.push({ at: this.time + delay, order: this.order++, run });
  }

  /** Runs everything due by now, in order, including what that schedules. */
  flush() {
    for (;;) {
      this.queue.sort((a, b) => a.at - b.at || a.order - b.order);
      const next = this.queue[0];
      if (!next || next.at > this.time) return;
      this.queue.shift();
      next.run();
    }
  }
}

// The server side, ported from syncplay/server.py

class ServerWatcher {
  position: number | null = null;
  lastUpdatedOn: number;
  file: Message | null = null;
  isReady = false;
  serverIgnoringOnTheFly = 0;
  clientIgnoringOnTheFly = 0;
  clientLatencyCalculation = 0;
  clientLatencyCalculationArrivalTime = 0;
  readonly ping: PingService;
  nextStateAt: number;

  constructor(
    readonly name: string,
    readonly room: ServerRoom,
    private readonly clock: Clock,
    readonly send: (message: Message) => void,
  ) {
    this.lastUpdatedOn = clock.time;
    this.ping = new PingService(clock.now);
    this.nextStateAt = clock.time + 0.1;
  }

  getPosition(): number | null {
    if (this.position === null) return null;
    const passed = this.room.playing ? this.clock.time - this.lastUpdatedOn : 0;
    return this.position + passed;
  }

  /** `Watcher.__lt__`: watchers without a position or file never count as the slowest. */
  isBehind(other: ServerWatcher): boolean {
    const mine = this.getPosition();
    if (mine === null || this.file === null) return false;
    const theirs = other.getPosition();
    if (theirs === null || other.file === null) return true;
    return mine < theirs;
  }

  /** `WatcherProtocol.sendState` on the server. */
  sendState(
    position: number,
    paused: boolean,
    doSeek: boolean,
    setBy: string | null,
    forced: boolean,
  ) {
    const processing = this.clientLatencyCalculationArrivalTime
      ? this.clock.time - this.clientLatencyCalculationArrivalTime
      : 0;
    const ping: Message = {
      latencyCalculation: this.ping.newTimestamp(),
      serverRtt: this.ping.getRtt(),
    };
    if (this.clientLatencyCalculation) {
      ping.clientLatencyCalculation = this.clientLatencyCalculation + processing;
      this.clientLatencyCalculation = 0;
    }
    const state: Message = { ping, playstate: { position: position || 0, paused, doSeek, setBy } };
    if (forced) this.serverIgnoringOnTheFly += 1;
    if (this.serverIgnoringOnTheFly || this.clientIgnoringOnTheFly) {
      const ignoring: Message = {};
      if (this.serverIgnoringOnTheFly) ignoring.server = this.serverIgnoringOnTheFly;
      if (this.clientIgnoringOnTheFly) {
        ignoring.client = this.clientIgnoringOnTheFly;
        this.clientIgnoringOnTheFly = 0;
      }
      state.ignoringOnTheFly = ignoring;
    }
    if (this.serverIgnoringOnTheFly === 0 || forced) this.send({ State: state });
  }

  /** `WatcherProtocol.handleState` and `Watcher.updateState`. */
  handleState(state: Message) {
    const ignore = state.ignoringOnTheFly as { server?: number; client?: number } | undefined;
    if (ignore?.server !== undefined && this.serverIgnoringOnTheFly === ignore.server) {
      this.serverIgnoringOnTheFly = 0;
    }
    if (ignore?.client !== undefined) this.clientIgnoringOnTheFly = ignore.client;
    const play = state.playstate as
      { position?: number; paused?: boolean; doSeek?: boolean } | undefined;
    const ping = state.ping as
      | { latencyCalculation?: number; clientRtt?: number; clientLatencyCalculation?: number }
      | undefined;
    if (ping) {
      this.clientLatencyCalculation = ping.clientLatencyCalculation ?? 0;
      this.clientLatencyCalculationArrivalTime = this.clock.time;
      this.ping.receiveMessage(ping.latencyCalculation, ping.clientRtt ?? 0);
    }
    if (this.serverIgnoringOnTheFly !== 0) return;
    const position = play?.position ?? null;
    const paused = play?.paused ?? null;
    const doSeek = play?.doSeek ?? false;
    const messageAge = this.ping.getLastForwardDelay();
    const pauseChanged =
      paused !== null && ((this.room.paused && !paused) || (!this.room.paused && paused));
    this.lastUpdatedOn = this.clock.time;
    if (pauseChanged) this.room.setPaused(Boolean(paused), this);
    if (position !== null) this.position = paused ? position : position + messageAge;
    if (doSeek || pauseChanged) this.room.forcePositionUpdate(this, doSeek);
  }
}

class ServerRoom {
  playing = false;
  setBy: ServerWatcher | null = null;
  position = 0;
  lastUpdate: number;
  readonly watchers: ServerWatcher[] = [];

  constructor(
    readonly name: string,
    private readonly clock: Clock,
  ) {
    this.lastUpdate = clock.time;
  }

  get paused() {
    return !this.playing;
  }

  /** `Room.getPosition`: the slowest watcher, re-read at most once a second. */
  getPosition(): number {
    const age = this.clock.time - this.lastUpdate;
    if (this.watchers.length > 0 && age > 1) {
      let slowest = this.watchers[0];
      for (const w of this.watchers.slice(1)) if (w.isBehind(slowest)) slowest = w;
      this.setBy = slowest;
      this.position = slowest.getPosition() ?? 0;
      this.lastUpdate = this.clock.time;
      return this.position;
    }
    return this.position + (this.playing ? age : 0);
  }

  setPaused(paused: boolean, setBy: ServerWatcher) {
    this.playing = !paused;
    this.setBy = setBy;
  }

  setPosition(position: number, setBy: ServerWatcher) {
    this.position = position;
    for (const w of this.watchers) {
      w.position = position;
      this.setBy = setBy;
    }
  }

  forcePositionUpdate(watcher: ServerWatcher, doSeek: boolean) {
    const position = watcher.getPosition() ?? 0;
    this.setPosition(position, watcher);
    for (const w of this.watchers) w.sendState(position, this.paused, doSeek, watcher.name, true);
  }

  sendRoomState(watcher: ServerWatcher, doSeek: boolean, forced: boolean) {
    const position = this.getPosition();
    watcher.sendState(position, this.paused, doSeek, this.setBy?.name ?? null, forced);
  }
}

// The browser side

export class SimPlayer {
  position: number;
  playing: boolean;
  rate = 1;
  stalledUntil = 0;
  seeks = 0;
  pauses = 0;
  rateChanges: number[] = [];
  notices: string[] = [];
  picks: Message[] = [];
  private stallStartedAt = 0;
  private stallNoticed = false;
  private stallReported = false;
  private commandSeq = 0;
  session: SyncSession | null = null;

  constructor(
    readonly name: string,
    private readonly party: Simulation,
    start: { position: number; playing: boolean },
    /** One way delay between this browser and our server. */
    readonly browserDelay: number,
    /** One way delay between our server and the Syncplay server. */
    readonly serverDelay: number,
  ) {
    this.position = start.position;
    this.playing = start.playing;
  }

  advance(dt: number, now: number) {
    const stalled = now < this.stalledUntil;
    if (
      this.stallNoticed &&
      stalled &&
      !this.stallReported &&
      now - this.stallStartedAt >= STALL_NOTICE
    ) {
      this.stallReported = true;
      const position = this.position;
      this.toServer(() => this.session?.playerStalled(position));
    }
    if (this.stallReported && !stalled) {
      this.stallReported = false;
      this.toServer(() => this.session?.playerLoaded());
    }
    if (!this.playing || stalled) return;
    this.position += dt * this.rate;
  }

  /**
   * The video stops loading for a while, while meant to be playing. A page sees that happen;
   * an unnoticed stall stands for anything else that holds a player back.
   */
  stall(seconds: number, noticed = true) {
    this.stallStartedAt = this.party.clock.time;
    this.stalledUntil = this.party.clock.time + seconds;
    this.stallNoticed = noticed;
  }

  // What the page does: act locally at once, then tell the room

  play() {
    this.playing = true;
    this.toServer(() => this.session?.playerAction(this.position, false, false));
  }

  pause() {
    this.playing = false;
    this.toServer(() => this.session?.playerAction(this.position, true, false));
  }

  seek(position: number) {
    this.position = position;
    this.toServer(() => this.session?.playerAction(position, !this.playing, true));
  }

  report() {
    const position = this.position;
    const paused = !this.playing;
    const seq = this.commandSeq;
    this.toServer(() => this.session?.playerReport(position, paused, seq));
  }

  fromServer(message: Message) {
    this.party.clock.after(this.browserDelay, () => {
      if (message.type === 'command') {
        this.commandSeq = message.seq as number;
        if (typeof message.seek === 'number') {
          this.position = message.seek;
          this.seeks += 1;
        }
        if (typeof message.paused === 'boolean') {
          if (message.paused && this.playing) this.pauses += 1;
          this.playing = !message.paused;
        }
        if (typeof message.rate === 'number') {
          this.rate = message.rate;
          this.rateChanges.push(message.rate);
        }
      } else if (message.type === 'picked') {
        this.picks.push(message);
      } else if (message.type === 'system') {
        this.notices.push(message.text as string);
      } else if (message.type === 'ping') {
        const sentAt = message.t as number;
        this.toServer(() => this.session?.pongFromBrowser(sentAt));
      }
    });
  }

  private toServer(run: () => void) {
    this.party.clock.after(this.browserDelay, run);
  }
}

export class Simulation {
  readonly clock = new Clock();
  readonly players: SimPlayer[] = [];
  private readonly room = new ServerRoom('Watch Party', this.clock);
  private readonly board = new PartyBoard();
  private nextReportAt = 0;
  private nextPingAt = 0;

  /** Someone opens the title and joins the room. */
  join(
    name: string,
    start: { position: number; playing: boolean },
    delays: { browser: number; server: number },
  ): SimPlayer {
    const player = new SimPlayer(name, this, start, delays.browser, delays.server);
    this.players.push(player);
    const toServerSide = (run: () => void) => this.clock.after(delays.server, run);
    let watcher: ServerWatcher | null = null;

    const serverReceive = (message: Message) => {
      if (message.Hello) {
        watcher = new ServerWatcher(name, this.room, this.clock, (reply) =>
          this.clock.after(delays.server, () => session.handleServerMessage(reply)),
        );
        const w = watcher;
        // `Room.addWatcher` and `Watcher.setRoom`
        if (this.room.watchers.length > 0) w.position = this.room.getPosition();
        for (const other of this.room.watchers) {
          other.send({
            Set: { user: { [name]: { room: { name: this.room.name }, event: { joined: true } } } },
          });
        }
        this.room.watchers.push(w);
        this.room.sendRoomState(w, true, true);
        w.send({ Hello: { username: name, room: { name: this.room.name } } });
      } else if (!watcher) {
        return;
      } else if (message.State) {
        watcher.handleState(message.State as Message);
      } else if (message.List === null) {
        const members: Message = {};
        for (const w of this.room.watchers)
          members[w.name] = { isReady: w.isReady, file: w.file ?? {} };
        watcher.send({ List: { [this.room.name]: members } });
      } else if (message.Set) {
        const set = message.Set as { ready?: { isReady: boolean }; file?: Message };
        const w = watcher;
        if (set.ready) {
          w.isReady = set.ready.isReady;
          for (const other of this.room.watchers) {
            other.send({ Set: { ready: { username: name, isReady: w.isReady } } });
          }
        }
        if (set.file) {
          w.file = set.file;
          for (const other of this.room.watchers) {
            other.send({
              Set: { user: { [name]: { room: { name: this.room.name }, file: set.file } } },
            });
          }
        }
      }
    };

    const session: SyncSession = new SyncSession(
      {
        username: name,
        room: this.room.name,
        fileName: 'Movie',
        durationSec: 7200,
        isReady: true,
        position: start.position,
        paused: !start.playing,
      },
      {
        toServer: (message) => toServerSide(() => serverReceive(message)),
        toBrowser: (message) => player.fromServer(message),
        joinParty: (member) =>
          this.board.join(
            { name: this.room.name, server: 's:1' },
            {
              ...member,
              identity: () => ({
                avatarUrl: `/api/users/avatar/${encodeURIComponent(name)}`,
                inApp: true,
              }),
            },
          ),
      },
      this.clock.now,
    );
    player.session = session;
    toServerSide(() => serverReceive(session.hello()));
    return player;
  }

  /** Someone closes the page: their session ends and the server tells the room. */
  leave(player: SimPlayer) {
    this.players.splice(this.players.indexOf(player), 1);
    player.session?.close();
    player.session = null;
    this.clock.after(player.serverDelay, () => {
      const index = this.room.watchers.findIndex((w) => w.name === player.name);
      if (index === -1) return;
      this.room.watchers.splice(index, 1);
      for (const other of this.room.watchers) {
        other.send({
          Set: {
            user: { [player.name]: { room: { name: this.room.name }, event: { left: true } } },
          },
        });
      }
    });
  }

  /** Runs the party for a while in simulated time. */
  run(seconds: number) {
    const end = this.clock.time + seconds;
    while (this.clock.time < end) {
      this.clock.time += STEP;
      for (const p of this.players) p.advance(STEP, this.clock.time);
      for (const w of this.room.watchers) {
        if (this.clock.time >= w.nextStateAt) {
          w.nextStateAt += SERVER_STATE_INTERVAL;
          this.room.sendRoomState(w, false, false);
        }
      }
      if (this.clock.time >= this.nextReportAt) {
        this.nextReportAt = this.clock.time + REPORT_INTERVAL;
        for (const p of this.players) p.report();
      }
      if (this.clock.time >= this.nextPingAt) {
        this.nextPingAt = this.clock.time + BROWSER_PING_INTERVAL;
        for (const p of this.players) p.session?.pingBrowser();
      }
      this.clock.flush();
    }
  }

  /** Where the Syncplay server believes the room is. */
  roomPosition(): number {
    return this.room.getPosition();
  }

  /** Largest gap between any two players right now. */
  spread(): number {
    const positions = this.players.map((p) => p.position);
    return Math.max(...positions) - Math.min(...positions);
  }
}
