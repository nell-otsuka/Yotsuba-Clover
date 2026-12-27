import crypto from 'node:crypto';
import type { WatchChoice } from './partyBoard.js';
import type { PlayerCommand } from './syncClient.js';
import type { SessionSettings } from './syncSession.js';

export interface ServerState {
  playstate?: {
    position?: number;
    paused?: boolean;
    doSeek?: boolean;
    setBy?: string | null;
  };
  ping?: { latencyCalculation?: number; clientLatencyCalculation?: number; serverRtt?: number };
  ignoringOnTheFly?: { server?: number; client?: number };
}

export interface BrowserCommand {
  type:
    | 'join'
    | 'leave'
    | 'ready'
    | 'chat'
    | 'file'
    | 'player'
    | 'action'
    | 'stalled'
    | 'loaded'
    | 'pick'
    | 'pong';
  server?: string;
  room?: string;
  password?: string;
  username?: string;
  /** The page that joins, to replace the connection it had before. */
  tabId?: string;
  isReturn?: boolean;
  fileName?: string;
  message?: string;
  itemId?: string;
  label?: string;
  season?: number;
  episode?: number;
  chosen?: boolean;
  durationSec?: number;
  position?: number;
  seq?: number;
  t?: number;
  isReady?: boolean;
  paused?: boolean;
  seeked?: boolean;
}

export interface BrowserCommandTarget {
  playerReport(position: number, paused: boolean, seq: number): void;
  playerAction(position: number, paused: boolean, seeked: boolean): void;
  playerStalled(position: number): void;
  playerLoaded(): void;
  pick(choice: WatchChoice): void;
  pongFromBrowser(sentAt: number): void;
  setReady(isReady: boolean): void;
  setFile(fileName: string, durationSec: number): void;
  chat(message: string): void;
}

export interface ParsedListMember {
  username: string;
  isReady: boolean;
  readyKnown: boolean;
  fileName?: string;
}

export interface ParsedSetUser {
  username: string;
  roomName?: string;
  joined: boolean;
  left: boolean;
  sharedPlaylists: boolean;
  fileName?: string;
}

export interface ParsedSetReady {
  username: string;
  isReady: boolean;
  isExplicit: boolean;
}

const TEXT_FIELDS = [
  'server',
  'room',
  'password',
  'username',
  'message',
  'fileName',
  'itemId',
  'label',
  'tabId',
] as const;
const NUMBER_FIELDS = ['position', 'durationSec', 'seq', 't', 'season', 'episode'] as const;
const BOOLEAN_FIELDS = ['isReady', 'paused', 'seeked', 'chosen', 'isReturn'] as const;

const VALID_COMMAND_TYPES = new Set<string>([
  'join',
  'leave',
  'ready',
  'chat',
  'file',
  'player',
  'action',
  'stalled',
  'loaded',
  'pick',
  'pong',
]);

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function isValidBrowserCommand(cmd: unknown): cmd is BrowserCommand {
  if (!isPlainObject(cmd)) return false;
  if (typeof cmd.type !== 'string' || !VALID_COMMAND_TYPES.has(cmd.type)) return false;
  if (TEXT_FIELDS.some((field) => cmd[field] != null && typeof cmd[field] !== 'string')) return false;
  if (NUMBER_FIELDS.some((field) => cmd[field] != null && !Number.isFinite(cmd[field]))) return false;
  if (BOOLEAN_FIELDS.some((field) => cmd[field] != null && typeof cmd[field] !== 'boolean')) {
    return false;
  }
  return true;
}

/** Returns null for anything that is not a well-formed command. */
export function parseBrowserCommand(raw: string): BrowserCommand | null {
  let cmd: unknown;
  try {
    cmd = JSON.parse(raw);
  } catch {
    return null;
  }
  return isValidBrowserCommand(cmd) ? cmd : null;
}

type SessionAction = (session: BrowserCommandTarget, cmd: BrowserCommand) => void;

const COMMAND_HANDLERS: Record<Exclude<BrowserCommand['type'], 'join' | 'leave'>, SessionAction> = {
  player: (session, cmd) => {
    if (cmd.position != null && cmd.paused != null) {
      session.playerReport(cmd.position, cmd.paused, cmd.seq ?? 0);
    }
  },
  action: (session, cmd) => {
    if (cmd.position != null && cmd.paused != null) {
      session.playerAction(cmd.position, cmd.paused, Boolean(cmd.seeked));
    }
  },
  stalled: (session, cmd) => {
    if (cmd.position != null) session.playerStalled(cmd.position);
  },
  loaded: (session) => session.playerLoaded(),
  pick: (session, cmd) => {
    if (cmd.itemId && cmd.label) {
      session.pick({
        itemId: cmd.itemId,
        season: cmd.season,
        episode: cmd.episode,
        label: cmd.label,
        chosen: Boolean(cmd.chosen),
      });
    }
  },
  pong: (session, cmd) => {
    if (cmd.t != null) session.pongFromBrowser(cmd.t);
  },
  ready: (session, cmd) => session.setReady(Boolean(cmd.isReady)),
  file: (session, cmd) => {
    if (cmd.fileName) session.setFile(cmd.fileName, cmd.durationSec || 0);
  },
  chat: (session, cmd) => {
    const text = cmd.message?.trim();
    if (text) session.chat(text);
  },
};

export function dispatchBrowserCommand(
  session: BrowserCommandTarget,
  cmd: BrowserCommand
): void {
  if (cmd.type === 'join' || cmd.type === 'leave') return;
  COMMAND_HANDLERS[cmd.type](session, cmd);
}

/** Turns a Syncplay server Error object into a clear message for the user. */
export function formatServerError(raw: unknown): string {
  const msg =
    isPlainObject(raw) && typeof raw.message === 'string' ? raw.message.trim() : '';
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

export function buildHelloMessage(settings: SessionSettings): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    username: settings.username,
    room: { name: settings.room },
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
  if (settings.password) {
    payload.password = crypto.createHash('md5').update(settings.password, 'utf8').digest('hex');
  }
  return { Hello: payload };
}

export function parseServerList(list: Record<string, unknown>, room: string): ParsedListMember[] {
  const rawMembers = list[room];
  const members = isPlainObject(rawMembers) ? rawMembers : {};
  return Object.entries(members).map(([username, info]) => {
    const safeInfo = isPlainObject(info) ? info : null;
    const file = safeInfo && isPlainObject(safeInfo.file) ? safeInfo.file : null;
    return {
      username,
      readyKnown: typeof safeInfo?.isReady === 'boolean',
      isReady: Boolean(safeInfo?.isReady),
      fileName: typeof file?.name === 'string' ? file.name : undefined,
    };
  });
}

export function parseSetPlaylistEmpty(set: Record<string, unknown>): boolean | null {
  const playlist = set.playlistChange;
  if (!isPlainObject(playlist) || !Array.isArray(playlist.files)) return null;
  return playlist.files.length === 0;
}

export function parseSetUsers(set: Record<string, unknown>): ParsedSetUser[] | null {
  const users = set.user;
  if (!isPlainObject(users)) return null;
  const parsed: ParsedSetUser[] = [];
  for (const [username, rawDetails] of Object.entries(users)) {
    if (!isPlainObject(rawDetails)) continue;
    const room = isPlainObject(rawDetails.room) ? rawDetails.room : undefined;
    const event = isPlainObject(rawDetails.event) ? rawDetails.event : undefined;
    const features = event && isPlainObject(event.features) ? event.features : undefined;
    const file = isPlainObject(rawDetails.file) ? rawDetails.file : undefined;
    parsed.push({
      username,
      roomName: typeof room?.name === 'string' ? room.name : undefined,
      joined: Boolean(event?.joined),
      left: Boolean(event?.left),
      sharedPlaylists: Boolean(features?.sharedPlaylists),
      fileName: typeof file?.name === 'string' ? file.name : undefined,
    });
  }
  return parsed;
}

export function parseSetReady(set: Record<string, unknown>): ParsedSetReady | null {
  const ready = set.ready;
  if (!isPlainObject(ready) || typeof ready.username !== 'string') return null;
  return {
    username: ready.username,
    isReady: Boolean(ready.isReady),
    isExplicit: typeof ready.isReady === 'boolean',
  };
}

export function buildBrowserCommandPayload(
  commands: PlayerCommand[],
  seq: number,
  playerPaused: boolean,
  browserRtt: number,
  playerRate: number
): Record<string, unknown> {
  const command: Record<string, unknown> = { type: 'command', seq };
  for (const c of commands) {
    if (c.kind === 'seek') command.seek = c.position;
    else if (c.kind === 'paused') command.paused = c.paused;
    else command.rate = c.rate;
  }
  // A playing player moves on while the command travels to it
  const willPlay = command.paused === false || (command.paused === undefined && !playerPaused);
  if (typeof command.seek === 'number' && willPlay) {
    command.seek = (command.seek as number) + (browserRtt / 2) * playerRate;
  }
  return command;
}

export interface StatePayloadInput {
  local: { position: number; paused: boolean } | null;
  doSeek: boolean;
  latencyCalculation: number | undefined;
  stateChange: boolean;
  clientIgnoringOnTheFly: number;
  serverIgnoringOnTheFly: number;
  clientLatencyCalculation: number;
  clientRtt: number;
}

export function buildStatePayload(input: StatePayloadInput): Record<string, unknown> {
  const state: Record<string, unknown> = {};
  const clientIgnoreNotSet =
    input.clientIgnoringOnTheFly === 0 || input.serverIgnoringOnTheFly !== 0;
  if ((clientIgnoreNotSet || input.stateChange) && input.local) {
    state.playstate = {
      position: input.local.position,
      paused: input.local.paused,
      ...(input.doSeek ? { doSeek: input.doSeek } : {}),
    };
  }
  state.ping = {
    ...(input.latencyCalculation ? { latencyCalculation: input.latencyCalculation } : {}),
    clientLatencyCalculation: input.clientLatencyCalculation,
    clientRtt: input.clientRtt,
  };
  if (input.serverIgnoringOnTheFly || input.clientIgnoringOnTheFly) {
    state.ignoringOnTheFly = {
      ...(input.serverIgnoringOnTheFly ? { server: input.serverIgnoringOnTheFly } : {}),
      ...(input.clientIgnoringOnTheFly ? { client: input.clientIgnoringOnTheFly } : {}),
    };
  }
  return state;
}

export interface AnnouncementInput {
  setBy: string;
  pauseFlipped: boolean;
  paused: boolean;
  doSeek: boolean;
  position: number;
  notReadyReason: string | null;
  isLoadingPeer: boolean;
  isExpectedResume: boolean;
}

/** Formats a chat line for a room action, omitting pauses and resumes caused by loading. */
export function formatAnnouncement(input: AnnouncementInput): string | null {
  const clock = formatClock(input.position);
  if (input.pauseFlipped && input.paused) {
    if (input.notReadyReason !== null) return `${input.notReadyReason}, paused at ${clock}`;
    return input.isLoadingPeer ? null : `${input.setBy} paused at ${clock}`;
  }
  if (input.pauseFlipped) {
    return input.isExpectedResume ? null : `${input.setBy} resumed`;
  }
  return input.doSeek ? `${input.setBy} jumped to ${clock}` : null;
}

