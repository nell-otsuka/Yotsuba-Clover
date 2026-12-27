import dns from 'node:dns';
import type http from 'node:http';
import net from 'node:net';
import tls from 'node:tls';
import { WebSocket, WebSocketServer } from 'ws';
import { SESSION_COOKIE } from '../middleware/auth.js';
import type { SessionStore } from '../store/sessionStore.js';
import type { UserProfileStore } from '../store/userProfileStore.js';
import { PartyBoard } from './syncplay/partyBoard.js';
import { SyncSession } from './syncplay/syncSession.js';
import { Live, readLive } from '../utils/live.js';

interface BrowserCommand {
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

/** How often the browser link delay is measured, in milliseconds. */
const BROWSER_PING_MS = 2000;
/** How often WebSocket liveness pings are sent, in milliseconds. */
const WS_PING_INTERVAL_MS = 30_000;
/** How long to wait for a Syncplay server to accept the connection before giving up. */
const CONNECT_TIMEOUT_MS = 10_000;
/** Maximum buffered bytes allowed per server line before disconnecting. */
const NO_ANSWER = 'The Syncplay server does not answer';
const WRONG_SERVER = 'This server does not work with Syncplay. Check the address.';
const MAX_SERVER_BUFFER_BYTES = 64 * 1024;
/** Maximum incoming WebSocket message size from a browser client. */
const MAX_WS_PAYLOAD_BYTES = 64 * 1024;
const DEFAULT_SYNCPLAY_PORT = 8999;

const SAFE_HOST_RE = /^[a-z0-9._:-]+$/i;

export function parseSyncplayAddress(raw: string): { host: string; port: number } | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const withoutScheme = trimmed.replace(/^syncplay:\/\//i, '');
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(withoutScheme)) return null;
  const authority = withoutScheme.replace(/\/.*$/, '');
  if (!authority || /[\s@?#]/.test(authority)) return null;

  // Bracketed IPv6 literal: [::1] or [::1]:8999
  if (authority.startsWith('[')) {
    const closeBracket = authority.indexOf(']');
    if (closeBracket <= 1) return null;
    const host = authority.slice(1, closeBracket);
    if (net.isIP(host) !== 6) return null;
    const rest = authority.slice(closeBracket + 1);
    if (!rest) return { host, port: DEFAULT_SYNCPLAY_PORT };
    if (!rest.startsWith(':')) return null;
    const portStr = rest.slice(1);
    if (!/^\d+$/.test(portStr)) return null;
    const portNum = Number(portStr);
    if (!Number.isInteger(portNum) || portNum <= 0 || portNum > 65535) return null;
    return { host, port: portNum };
  }

  const firstColon = authority.indexOf(':');
  const lastColon = authority.lastIndexOf(':');
  if (firstColon !== -1 && firstColon !== lastColon) {
    // Unbracketed IPv6 literal without port
    if (net.isIP(authority) === 6) return { host: authority, port: DEFAULT_SYNCPLAY_PORT };
    return null;
  }

  if (lastColon > 0) {
    const host = authority.slice(0, lastColon);
    const portStr = authority.slice(lastColon + 1);
    if (!host || !SAFE_HOST_RE.test(host) || !/^\d+$/.test(portStr)) return null;
    const portNum = Number(portStr);
    if (!Number.isInteger(portNum) || portNum <= 0 || portNum > 65535) return null;
    return { host, port: portNum };
  }

  if (lastColon === 0 || !SAFE_HOST_RE.test(authority)) return null;
  return { host: authority, port: DEFAULT_SYNCPLAY_PORT };
}

function normalizeHost(host: string): string {
  return host.trim().replace(/^\[|\]$/g, '').replace(/\.$/, '').toLowerCase();
}

function expandIpv6ToWords(ip: string): number[] | null {
  let addr = ip.toLowerCase();
  const zoneIdx = addr.indexOf('%');
  if (zoneIdx !== -1) addr = addr.slice(0, zoneIdx);

  // Convert trailing IPv4 dotted quad if present (e.g. ::ffff:127.0.0.1)
  const lastColon = addr.lastIndexOf(':');
  const tail = lastColon !== -1 ? addr.slice(lastColon + 1) : '';
  if (tail.includes('.')) {
    const octets = tail.split('.').map(Number);
    if (octets.length !== 4 || octets.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
      return null;
    }
    const w1 = ((octets[0] << 8) | octets[1]).toString(16);
    const w2 = ((octets[2] << 8) | octets[3]).toString(16);
    addr = `${addr.slice(0, lastColon + 1)}${w1}:${w2}`;
  }

  const halves = addr.split('::');
  if (halves.length > 2) return null;
  const left = halves[0] ? halves[0].split(':') : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  if (halves.length === 1 && left.length !== 8) return null;
  const missing = 8 - left.length - right.length;
  if (missing < 0) return null;
  const full = [...left, ...Array<string>(missing).fill('0'), ...right];
  const words = full.map((part) => Number.parseInt(part, 16));
  if (words.length !== 8 || words.some((w) => !Number.isInteger(w) || w < 0 || w > 0xffff)) {
    return null;
  }
  return words;
}

function isBlockedIpv4Octets(a: number, b: number): boolean {
  // Loopback (127.0.0.0/8), unspecified (0.0.0.0/8), link-local/metadata (169.254.0.0/16), multicast (224.0.0.0/4)
  if (a === 0 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a >= 224) return true;
  return false;
}

/** Returns true if an IP literal targets loopback, unspecified, link-local, metadata, or multicast ranges. */
export function isBlockedSyncplayIp(ip: string): boolean {
  const family = net.isIP(ip);
  if (family === 4) {
    const octets = ip.split('.').map(Number);
    return isBlockedIpv4Octets(octets[0], octets[1]);
  }
  if (family === 6) {
    const words = expandIpv6ToWords(ip);
    if (!words) return true;
    // Unspecified :: or loopback ::1
    const allZeroPrefix = words.slice(0, 7).every((w) => w === 0);
    if (allZeroPrefix && (words[7] === 0 || words[7] === 1)) return true;
    // IPv4-mapped (::ffff:0:0/96) or IPv4-compatible (::/96)
    const zeroToFive = words.slice(0, 5).every((w) => w === 0);
    if (zeroToFive && (words[5] === 0xffff || words[5] === 0)) {
      const a = (words[6] >> 8) & 0xff;
      const b = words[6] & 0xff;
      return isBlockedIpv4Octets(a, b);
    }
    // Link-local fe80::/10
    if ((words[0] & 0xffc0) === 0xfe80) return true;
    // Multicast ff00::/8
    if ((words[0] & 0xff00) === 0xff00) return true;
    return false;
  }
  return false;
}

function isConfiguredSyncplayServer(host: string, port: number, configuredServer?: string): boolean {
  if (!configuredServer) return false;
  const parsed = parseSyncplayAddress(configuredServer);
  if (!parsed) return false;
  return port === parsed.port && normalizeHost(host) === normalizeHost(parsed.host);
}

/** Guards against connecting to loopback, link-local, or cloud metadata hosts unless explicitly configured. */
export function isAllowedSyncplayHost(
  host: string,
  configuredServer?: string,
  port = DEFAULT_SYNCPLAY_PORT
): boolean {
  if (isConfiguredSyncplayServer(host, port, configuredServer)) return true;
  const normalized = normalizeHost(host);
  if (!normalized) return false;
  if (
    normalized === 'localhost' ||
    normalized.endsWith('.localhost') ||
    normalized === 'metadata.google.internal' ||
    normalized === 'metadata.goog'
  ) {
    return false;
  }
  if (net.isIP(normalized) !== 0) {
    return !isBlockedSyncplayIp(normalized);
  }
  return true;
}

function createSafeLookup(isConfigured: boolean): net.LookupFunction {
  return (hostname, options, callback) => {
    if (isConfigured) {
      dns.lookup(hostname, options, callback);
      return;
    }
    dns.lookup(hostname, options, (err, address, family) => {
      if (err) {
        callback(err, address, family);
        return;
      }
      if (Array.isArray(address)) {
        const safe = address.filter((entry) => !isBlockedSyncplayIp(entry.address));
        if (safe.length === 0) {
          callback(new Error('Blocked Syncplay server address'), address, family);
          return;
        }
        callback(null, safe);
        return;
      }
      if (isBlockedSyncplayIp(address)) {
        callback(new Error('Blocked Syncplay server address'), address, family);
        return;
      }
      callback(null, address, family);
    });
  };
}

function parseCookieHeader(header?: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const raw = part.slice(idx + 1).trim();
    try {
      out[key] = decodeURIComponent(raw);
    } catch {
      out[key] = raw;
    }
  }
  return out;
}

const TEXT_FIELDS = ['server', 'room', 'password', 'username', 'message', 'fileName', 'itemId', 'label', 'tabId'] as const;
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

function isValidBrowserCommand(cmd: unknown): cmd is BrowserCommand {
  if (!cmd || typeof cmd !== 'object' || Array.isArray(cmd)) return false;
  const rec = cmd as Record<string, unknown>;
  if (typeof rec.type !== 'string' || !VALID_COMMAND_TYPES.has(rec.type)) return false;
  if (TEXT_FIELDS.some((field) => rec[field] != null && typeof rec[field] !== 'string')) return false;
  if (NUMBER_FIELDS.some((field) => rec[field] != null && !Number.isFinite(rec[field]))) return false;
  if (BOOLEAN_FIELDS.some((field) => rec[field] != null && typeof rec[field] !== 'boolean')) return false;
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

const nowSeconds = () => performance.now() / 1000;

/** Carries one browser page's watch party to the Syncplay server and back. */
class SyncplayConnection {
  private tcp: net.Socket | tls.TLSSocket | null = null;
  private buffer = '';
  private session: SyncSession | null = null;
  private connectTimer: NodeJS.Timeout | null = null;
  private handshakeDone = false;
  private tlsUpgraded = false;
  private currentHost = '';
  private isAlive = true;
  private pageKey = '';
  private readonly pingTimer: NodeJS.Timeout;
  private readonly wsLivenessTimer: NodeJS.Timeout;

  constructor(
    private readonly ws: WebSocket,
    private readonly userId: string,
    private readonly board: PartyBoard,
    /** The connection of each open page. */
    private readonly pages: Map<string, SyncplayConnection>,
    private readonly getChatColor?: (userId: string) => string | undefined,
    private readonly getAvatarUrl?: (userId: string) => string | undefined,
    private readonly configuredServer?: string,
    private readonly acceptsAnyCertificate = false
  ) {
    this.pingTimer = setInterval(() => this.session?.pingBrowser(), BROWSER_PING_MS);
    this.pingTimer.unref?.();
    this.ws.on('pong', () => {
      this.isAlive = true;
    });
    this.wsLivenessTimer = setInterval(() => {
      if (!this.isAlive) {
        this.close();
        this.ws.terminate();
        return;
      }
      this.isAlive = false;
      if (this.ws.readyState === WebSocket.OPEN) {
        this.ws.ping();
      }
    }, WS_PING_INTERVAL_MS);
    this.wsLivenessTimer.unref?.();
  }

  private sendWs(payload: Record<string, unknown>) {
    if (this.ws.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(payload));
  }

  private sendSyncplay(payload: Record<string, unknown>) {
    if (this.tcp && !this.tcp.destroyed) this.tcp.write(`${JSON.stringify(payload)}\r\n`);
  }

  private attachSocketListeners(sock: net.Socket | tls.TLSSocket) {
    sock.setEncoding('utf8');
    sock.on('data', (chunk: string) => {
      if (this.tcp !== sock) return;
      if (this.buffer.length + chunk.length > MAX_SERVER_BUFFER_BYTES && chunk.indexOf('\n') === -1) {
        this.sendWs({ type: 'error', message: WRONG_SERVER });
        this.disconnect();
        return;
      }
      this.buffer += chunk;
      let newlineIdx = this.buffer.indexOf('\n');
      while (newlineIdx !== -1) {
        if (newlineIdx > MAX_SERVER_BUFFER_BYTES) {
          this.sendWs({ type: 'error', message: WRONG_SERVER });
          this.disconnect();
          return;
        }
        const line = this.buffer.slice(0, newlineIdx).trim();
        this.buffer = this.buffer.slice(newlineIdx + 1);
        if (line) this.handleServerLine(line);
        if (this.tcp !== sock) return;
        newlineIdx = this.buffer.indexOf('\n');
      }
      if (this.buffer.length > MAX_SERVER_BUFFER_BYTES) {
        this.sendWs({ type: 'error', message: WRONG_SERVER });
        this.disconnect();
      }
    });
    sock.on('error', (err: NodeJS.ErrnoException) => {
      if (this.tcp !== sock) return;
      const unknownAddress = err.code === 'ENOTFOUND' || err.code === 'EAI_AGAIN';
      this.sendWs({
        type: 'error',
        message: unknownAddress
          ? 'This Syncplay server could not be found. It may be offline.'
          : NO_ANSWER,
      });
      this.disconnect();
    });
    sock.on('close', () => {
      if (this.tcp !== sock) return;
      if (this.handshakeDone) {
        this.sendWs({ type: 'disconnected' });
      } else {
        this.sendWs({ type: 'error', message: NO_ANSWER });
      }
      this.disconnect();
    });
  }

  private handleServerLine(line: string) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(line);
    } catch {
      this.sendWs({
        type: 'error',
        message: WRONG_SERVER,
      });
      this.disconnect();
      return;
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      this.sendWs({
        type: 'error',
        message: WRONG_SERVER,
      });
      this.disconnect();
      return;
    }
    const message = parsed as Record<string, unknown>;
    try {
      if (message.TLS && typeof message.TLS === 'object' && !Array.isArray(message.TLS)) {
        this.handleTls(message.TLS as { startTLS?: string });
        return;
      }
      if (message.Hello && typeof message.Hello === 'object' && !Array.isArray(message.Hello)) {
        this.handshakeDone = true;
        this.clearConnectTimer();
      }
      this.session?.handleServerMessage(message);
      if (message.Error) {
        this.disconnect();
      }
    } catch {
      this.sendWs({ type: 'error', message: WRONG_SERVER });
      this.disconnect();
    }
  }

  /** Upgrades to TLS when the server offers it, then says hello. */
  private handleTls(reply: { startTLS?: string }) {
    const sayHello = () => {
      if (this.session) this.sendSyncplay(this.session.hello());
    };
    if (
      reply.startTLS !== 'true' ||
      !this.tcp ||
      this.tlsUpgraded ||
      this.tcp instanceof tls.TLSSocket
    ) {
      sayHello();
      return;
    }
    const rawSock = this.tcp;
    rawSock.removeAllListeners('data');
    rawSock.removeAllListeners('error');
    rawSock.removeAllListeners('close');
    this.tlsUpgraded = true;
    const tlsOptions: tls.ConnectionOptions = {
      socket: rawSock,
      rejectUnauthorized: !this.acceptsAnyCertificate,
      ...(net.isIP(this.currentHost) === 0 ? { servername: this.currentHost } : {}),
    };
    const tlsSock = tls.connect(tlsOptions, sayHello);
    this.tcp = tlsSock;
    this.attachSocketListeners(tlsSock);
  }

  /** A page that lost its connection comes back before the old one is noticed to be dead. */
  private replaceOldConnection(tabId: string) {
    this.pageKey = `${this.userId}:${tabId}`;
    const old = this.pages.get(this.pageKey);
    this.pages.set(this.pageKey, this);
    if (!old || old === this) return;
    old.close();
    old.ws.terminate();
  }

  private join(cmd: BrowserCommand) {
    this.disconnect();
    if (cmd.tabId) this.replaceOldConnection(cmd.tabId);
    const parsed = parseSyncplayAddress(cmd.server || '');
    if (!parsed) {
      this.sendWs({ type: 'error', message: 'This is not a server address. Example: syncplay.pl:8999' });
      return;
    }
    const { host, port } = parsed;
    if (!isAllowedSyncplayHost(host, this.configuredServer, port)) {
      this.sendWs({ type: 'error', message: 'This address is private. An admin can set it as the server in Settings.' });
      return;
    }
    const room = cmd.room?.trim() || 'Watch Party';
    this.currentHost = host;
    this.handshakeDone = false;
    this.tlsUpgraded = false;
    this.session = new SyncSession(
      {
        username: cmd.username || 'Yotsuba',
        room,
        password: cmd.password || undefined,
        fileName: cmd.fileName || '',
        durationSec: cmd.durationSec || 0,
        isReady: cmd.isReady ?? true,
        position: cmd.position ?? 0,
        paused: cmd.paused ?? true,
        isReturn: cmd.isReturn,
      },
      {
        toServer: (m) => this.sendSyncplay(m),
        toBrowser: (m) => this.sendWs(m),
        joinParty: (member) =>
          this.board.join(
            { name: this.session?.settings.room || room, server: `${host}:${port}` },
            {
              ...member,
              identity: () => ({
                avatarUrl: this.getAvatarUrl?.(this.userId),
                chatColor: this.getChatColor?.(this.userId),
                inApp: true,
              }),
            }
          ),
      },
      nowSeconds
    );
    this.connectTimer = setTimeout(() => {
      this.connectTimer = null;
      if (!this.handshakeDone) {
        this.sendWs({ type: 'error', message: NO_ANSWER });
        this.disconnect();
      }
    }, CONNECT_TIMEOUT_MS);
    const sock = net.createConnection(
      { host, port, lookup: createSafeLookup(isConfiguredSyncplayServer(host, port, this.configuredServer)) },
      () => {
        this.sendSyncplay({ TLS: { startTLS: 'send' } });
      }
    );
    this.tcp = sock;
    this.attachSocketListeners(sock);
  }

  handleBrowserMessage(raw: string) {
    const cmd = parseBrowserCommand(raw);
    if (!cmd) return;
    if (cmd.type === 'join') {
      this.join(cmd);
      return;
    }
    if (cmd.type === 'leave') {
      this.disconnect();
      return;
    }
    const session = this.session;
    if (!session) return;
    switch (cmd.type) {
      case 'player':
        if (cmd.position != null && cmd.paused != null) {
          session.playerReport(cmd.position, cmd.paused, cmd.seq ?? 0);
        }
        break;
      case 'action':
        if (cmd.position != null && cmd.paused != null) {
          session.playerAction(cmd.position, cmd.paused, Boolean(cmd.seeked));
        }
        break;
      case 'stalled':
        if (cmd.position != null) session.playerStalled(cmd.position);
        break;
      case 'loaded':
        session.playerLoaded();
        break;
      case 'pick':
        if (cmd.itemId && cmd.label) {
          session.pick({
            itemId: cmd.itemId,
            season: cmd.season,
            episode: cmd.episode,
            label: cmd.label,
            chosen: Boolean(cmd.chosen),
          });
        }
        break;
      case 'pong':
        if (cmd.t != null) session.pongFromBrowser(cmd.t);
        break;
      case 'ready':
        session.setReady(Boolean(cmd.isReady));
        break;
      case 'file':
        if (cmd.fileName) session.setFile(cmd.fileName, cmd.durationSec || 0);
        break;
      case 'chat':
        if (cmd.message?.trim()) session.chat(cmd.message.trim());
        break;
    }
  }

  private clearConnectTimer() {
    if (this.connectTimer) {
      clearTimeout(this.connectTimer);
      this.connectTimer = null;
    }
  }

  private disconnect() {
    this.clearConnectTimer();
    this.handshakeDone = false;
    this.tlsUpgraded = false;
    this.currentHost = '';
    if (this.tcp) {
      // A connection we drop on purpose must not report itself as lost
      this.tcp.removeAllListeners();
      this.tcp.on('error', () => undefined);
      this.tcp.destroy();
      this.tcp = null;
    }
    this.buffer = '';
    this.session?.close();
    this.session = null;
  }

  /** The page left: drops the connection and leaves the room. */
  close() {
    clearInterval(this.pingTimer);
    clearInterval(this.wsLivenessTimer);
    if (this.pages.get(this.pageKey) === this) this.pages.delete(this.pageKey);
    this.disconnect();
  }
}

export interface SyncplayBridgeOptions {
  configuredServer?: Live<string>;
  acceptsAnyCertificate?: () => boolean;
}

export function attachSyncplayBridge(
  server: http.Server,
  sessions: SessionStore,
  board: PartyBoard = new PartyBoard(),
  profiles?: UserProfileStore,
  options?: SyncplayBridgeOptions
) {
  const pages = new Map<string, SyncplayConnection>();
  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_WS_PAYLOAD_BYTES });
  const getChatColor = (userId: string) => profiles?.getPrefs(userId).chatColor;
  const getAvatarUrl = (userId: string) => profiles?.getAvatarUrl(userId);

  server.on('upgrade', (req, socket, head) => {
    // Nothing else listens for errors on this socket, and an unhandled one stops the server
    socket.on('error', () => socket.destroy());
    const url = req.url || '';
    const configuredServer = readLive(options?.configuredServer ?? '');
    if (!configuredServer || !url.startsWith('/api/ws/syncplay')) {
      socket.end('HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n');
      return;
    }

    const cookies = parseCookieHeader(req.headers.cookie);
    const sid = cookies[SESSION_COOKIE];
    const session = sid ? sessions.get(sid) : null;
    if (!session) {
      socket.end('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');
      return;
    }

    wss.handleUpgrade(req, socket, head, (ws) => {
      // Whoever signs out or loses the account also leaves the room
      const sessionTimer = setInterval(() => {
        if (!sessions.get(sid)) ws.close();
      }, WS_PING_INTERVAL_MS);
      sessionTimer.unref?.();
      const connection = new SyncplayConnection(
        ws,
        session.userId,
        board,
        pages,
        getChatColor,
        getAvatarUrl,
        configuredServer,
        options?.acceptsAnyCertificate?.()
      );
      ws.on('message', (data) => connection.handleBrowserMessage(data.toString('utf8')));
      ws.on('close', () => {
        clearInterval(sessionTimer);
        connection.close();
      });
      ws.on('error', () => ws.terminate());
    });
  });
}
