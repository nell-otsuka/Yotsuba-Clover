import http from 'node:http';
import net from 'node:net';
import tls from 'node:tls';
import { WebSocket, WebSocketServer } from 'ws';
import { SESSION_COOKIE } from '../middleware/auth.js';
import { SessionStore } from '../store/sessionStore.js';
import { UserProfileStore } from '../store/userProfileStore.js';
import { ChatNames } from './chatNames.js';
import { PartyBoard } from './syncplay/partyBoard.js';
import { SyncSession } from './syncplay/syncSession.js';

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
/** How long to wait for a Syncplay server to accept the connection before giving up. */
const CONNECT_TIMEOUT_MS = 10_000;

export function parseSyncplayAddress(raw: string): { host: string; port: number } {
  const cleaned = raw.trim().replace(/^[a-z]+:\/\//i, '').replace(/\/.*$/, '');
  const lastColon = cleaned.lastIndexOf(':');
  if (lastColon > 0) {
    const portNum = Number(cleaned.slice(lastColon + 1));
    if (Number.isInteger(portNum) && portNum > 0 && portNum <= 65535) {
      return { host: cleaned.slice(0, lastColon), port: portNum };
    }
  }
  return { host: cleaned || 'syncplay.pl', port: 8999 };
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

const TEXT_FIELDS = ['server', 'room', 'password', 'username', 'message', 'fileName', 'itemId', 'label'] as const;
const NUMBER_FIELDS = ['position', 'durationSec', 'seq', 't', 'season', 'episode'] as const;
const BOOLEAN_FIELDS = ['isReady', 'paused', 'seeked', 'chosen'] as const;

/** Returns null for anything that is not a well-formed command. */
export function parseBrowserCommand(raw: string): BrowserCommand | null {
  let cmd: Record<string, unknown> | null;
  try {
    cmd = JSON.parse(raw) as Record<string, unknown> | null;
  } catch {
    return null;
  }
  if (!cmd || typeof cmd !== 'object' || typeof cmd.type !== 'string') return null;
  if (TEXT_FIELDS.some((field) => cmd[field] != null && typeof cmd[field] !== 'string')) return null;
  if (NUMBER_FIELDS.some((field) => cmd[field] != null && !Number.isFinite(cmd[field]))) return null;
  if (BOOLEAN_FIELDS.some((field) => cmd[field] != null && typeof cmd[field] !== 'boolean')) return null;
  return cmd as unknown as BrowserCommand;
}

const nowSeconds = () => Date.now() / 1000;

/** Carries one browser page's watch party to the Syncplay server and back. */
class SyncplayConnection {
  private tcp: net.Socket | tls.TLSSocket | null = null;
  private buffer = '';
  private session: SyncSession | null = null;
  private connectTimer: NodeJS.Timeout | null = null;
  private handshakeDone = false;
  private readonly pingTimer: NodeJS.Timeout;

  constructor(
    private readonly ws: WebSocket,
    private readonly userId: string,
    private readonly names: ChatNames,
    private readonly board: PartyBoard
  ) {
    this.pingTimer = setInterval(() => this.session?.pingBrowser(), BROWSER_PING_MS);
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
      this.buffer += chunk;
      let newlineIdx = this.buffer.indexOf('\n');
      while (newlineIdx !== -1) {
        const line = this.buffer.slice(0, newlineIdx).trim();
        this.buffer = this.buffer.slice(newlineIdx + 1);
        if (line) this.handleServerLine(line);
        newlineIdx = this.buffer.indexOf('\n');
      }
    });
    sock.on('error', () => {
      this.sendWs({ type: 'error', message: 'Could not reach the Syncplay server.' });
      this.disconnect();
    });
    sock.on('close', () => {
      if (this.handshakeDone) {
        this.sendWs({ type: 'disconnected' });
      } else {
        this.sendWs({ type: 'error', message: 'Could not connect to the Syncplay server.' });
      }
      this.disconnect();
    });
  }

  private handleServerLine(line: string) {
    let message: Record<string, unknown>;
    try {
      message = JSON.parse(line) as Record<string, unknown>;
    } catch {
      return;
    }
    if (message.TLS && typeof message.TLS === 'object') {
      this.handleTls(message.TLS as { startTLS?: string });
      return;
    }
    if (message.Hello) {
      this.handshakeDone = true;
      this.clearConnectTimer();
    }
    this.session?.handleServerMessage(message);
    if (message.Error) {
      this.disconnect();
    }
  }

  /** Upgrades to TLS when the server offers it, then says hello. */
  private handleTls(reply: { startTLS?: string }) {
    const sayHello = () => {
      if (this.session) this.sendSyncplay(this.session.hello());
    };
    if (reply.startTLS !== 'true' || !(this.tcp instanceof net.Socket)) {
      sayHello();
      return;
    }
    const rawSock = this.tcp;
    rawSock.removeAllListeners('data');
    rawSock.removeAllListeners('error');
    rawSock.removeAllListeners('close');
    const tlsSock = tls.connect({ socket: rawSock, rejectUnauthorized: false }, sayHello);
    this.tcp = tlsSock;
    this.attachSocketListeners(tlsSock);
  }

  private join(cmd: BrowserCommand) {
    this.disconnect();
    const { host, port } = parseSyncplayAddress(cmd.server || '');
    const room = cmd.room?.trim() || 'Watch Party';
    this.handshakeDone = false;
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
      },
      {
        toServer: (m) => this.sendSyncplay(m),
        toBrowser: (m) => this.sendWs(m),
        joinParty: (member) => this.board.join({ name: room, server: `${host}:${port}` }, member),
      },
      nowSeconds,
      this.names,
      this.userId
    );
    this.connectTimer = setTimeout(() => {
      this.connectTimer = null;
      if (!this.handshakeDone) {
        this.sendWs({ type: 'error', message: 'Could not reach the Syncplay server.' });
        this.disconnect();
      }
    }, CONNECT_TIMEOUT_MS);
    const sock = net.createConnection({ host, port }, () => {
      this.sendSyncplay({ TLS: { startTLS: 'send' } });
    });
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

  /** The page left: drops the connection and frees the chat name. */
  close() {
    clearInterval(this.pingTimer);
    this.disconnect();
  }
}

export function attachSyncplayBridge(
  server: http.Server,
  sessions: SessionStore,
  board: PartyBoard,
  profiles?: UserProfileStore
) {
  const wss = new WebSocketServer({ noServer: true });
  const names = new ChatNames((userId) => profiles?.getPrefs(userId).chatColor);

  server.on('upgrade', (req, socket, head) => {
    // Nothing else listens for errors on this socket, and an unhandled one stops the server
    socket.on('error', () => socket.destroy());
    const url = req.url || '';
    if (!url.startsWith('/api/ws/syncplay')) {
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
      const connection = new SyncplayConnection(ws, session.userId, names, board);
      ws.on('message', (data) => connection.handleBrowserMessage(data.toString('utf8')));
      ws.on('close', () => connection.close());
      ws.on('error', () => ws.terminate());
    });
  });
}
