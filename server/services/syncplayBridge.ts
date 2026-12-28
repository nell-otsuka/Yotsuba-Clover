import type http from 'node:http';
import net from 'node:net';
import tls from 'node:tls';
import { WebSocket, WebSocketServer } from 'ws';
import { SESSION_COOKIE } from '../middleware/auth.js';
import type { SessionStore } from '../store/sessionStore.js';
import type { UserProfileStore } from '../store/userProfileStore.js';
import { Live, readLive } from '../utils/live.js';
import { PartyBoard } from './syncplay/partyBoard.js';
import {
  createSyncplayLookup,
  isAllowedSyncplayHost,
  isAllowedUpgradeOrigin,
  isBlockedSyncplayIp,
  isConfiguredSyncplayServer,
  parseSyncplayAddress,
} from './syncplay/syncplayAddress.js';
import {
  BrowserCommand,
  dispatchBrowserCommand,
  isPlainObject,
  parseBrowserCommand,
} from './syncplay/syncProtocol.js';
import { SyncSession } from './syncplay/syncSession.js';

export { isAllowedSyncplayHost, isBlockedSyncplayIp, parseBrowserCommand, parseSyncplayAddress };

const BROWSER_PING_MS = 2000;
const WS_PING_INTERVAL_MS = 30_000;
const CONNECT_TIMEOUT_MS = 10_000;
const NO_ANSWER = 'The Syncplay server does not answer';
const WRONG_SERVER = 'This server does not work with Syncplay. Check the address.';
const MAX_SERVER_BUFFER_BYTES = 64 * 1024;
const MAX_WS_PAYLOAD_BYTES = 64 * 1024;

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
  private currentPort = 0;
  private isAlive = true;
  private pageKey = '';
  private readonly pingTimer: NodeJS.Timeout;
  private readonly wsLivenessTimer: NodeJS.Timeout;

  constructor(
    private readonly ws: WebSocket,
    private readonly userId: string,
    private readonly board: PartyBoard,
    private readonly pages: Map<string, SyncplayConnection>,
    private readonly getChatColor?: (userId: string) => string | undefined,
    private readonly getAvatarUrl?: (userId: string) => string | undefined,
    private readonly getConfiguredServer: () => string = () => '',
    private readonly acceptsAnyCertificate: () => boolean = () => false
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
      if (this.ws.readyState === WebSocket.OPEN) this.ws.ping();
    }, WS_PING_INTERVAL_MS);
    this.wsLivenessTimer.unref?.();
  }

  private sendWs(payload: Record<string, unknown>) {
    if (this.ws.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(payload));
  }

  private sendSyncplay(payload: Record<string, unknown>) {
    if (this.tcp && !this.tcp.destroyed) this.tcp.write(`${JSON.stringify(payload)}\r\n`);
  }

  private failWrongServer() {
    this.sendWs({ type: 'error', message: WRONG_SERVER });
    this.disconnect();
  }

  private handleSocketData(sock: net.Socket | tls.TLSSocket, chunk: string) {
    if (this.tcp !== sock) return;
    if (this.buffer.length + chunk.length > MAX_SERVER_BUFFER_BYTES && !chunk.includes('\n')) {
      this.failWrongServer();
      return;
    }
    this.buffer += chunk;
    let newlineIdx = this.buffer.indexOf('\n');
    while (newlineIdx !== -1) {
      if (newlineIdx > MAX_SERVER_BUFFER_BYTES) {
        this.failWrongServer();
        return;
      }
      const line = this.buffer.slice(0, newlineIdx).trim();
      this.buffer = this.buffer.slice(newlineIdx + 1);
      if (line) this.handleServerLine(line);
      if (this.tcp !== sock) return;
      newlineIdx = this.buffer.indexOf('\n');
    }
    if (this.buffer.length > MAX_SERVER_BUFFER_BYTES) this.failWrongServer();
  }

  private attachSocketListeners(sock: net.Socket | tls.TLSSocket) {
    sock.setEncoding('utf8');
    sock.on('data', (chunk: string) => this.handleSocketData(sock, chunk));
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
      this.sendWs(this.handshakeDone ? { type: 'disconnected' } : { type: 'error', message: NO_ANSWER });
      this.disconnect();
    });
  }

  private handleServerLine(line: string) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(line);
    } catch {
      this.failWrongServer();
      return;
    }
    if (!isPlainObject(parsed)) {
      this.failWrongServer();
      return;
    }
    try {
      if (isPlainObject(parsed.TLS)) {
        this.handleTls(parsed.TLS as { startTLS?: string });
        return;
      }
      if (isPlainObject(parsed.Hello)) {
        this.handshakeDone = true;
        this.clearConnectTimer();
      }
      this.session?.handleServerMessage(parsed);
      if (parsed.Error) this.disconnect();
    } catch {
      this.failWrongServer();
    }
  }

  /** Only the server the host chose may go without a valid certificate, never one a viewer typed in. */
  private checksCertificate(): boolean {
    const isOwnServer = isConfiguredSyncplayServer(
      this.currentHost, this.currentPort, this.getConfiguredServer()
    );
    return !(isOwnServer && this.acceptsAnyCertificate());
  }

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
    // Nothing that came before counts as said in private
    this.buffer = '';
    const tlsSock = tls.connect(
      { socket: rawSock, host: this.currentHost, rejectUnauthorized: this.checksCertificate(), ...(net.isIP(this.currentHost) === 0 ? { servername: this.currentHost } : {}) },
      sayHello
    );
    this.tcp = tlsSock;
    this.attachSocketListeners(tlsSock);
  }

  private replaceOldConnection(tabId: string) {
    const nextKey = `${this.userId}:${tabId}`;
    if (this.pageKey && this.pageKey !== nextKey && this.pages.get(this.pageKey) === this) {
      this.pages.delete(this.pageKey);
    }
    this.pageKey = nextKey;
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
    const configuredServer = this.getConfiguredServer();
    if (!isAllowedSyncplayHost(host, configuredServer, port)) {
      this.sendWs({ type: 'error', message: 'This address is private. An admin can set it as the server in Settings.' });
      return;
    }
    const room = cmd.room?.trim() || 'Watch Party';
    this.currentHost = host;
    this.currentPort = port;
    this.handshakeDone = false;
    this.tlsUpgraded = false;
    this.session = this.createSession(cmd, host, port, room);
    this.connectTimer = setTimeout(() => {
      this.connectTimer = null;
      if (!this.handshakeDone) {
        this.sendWs({ type: 'error', message: NO_ANSWER });
        this.disconnect();
      }
    }, CONNECT_TIMEOUT_MS);
    const sock = net.createConnection(
      { host, port, lookup: createSyncplayLookup(isConfiguredSyncplayServer(host, port, configuredServer)) },
      () => this.sendSyncplay({ TLS: { startTLS: 'send' } })
    );
    this.tcp = sock;
    this.attachSocketListeners(sock);
  }

  private createSession(cmd: BrowserCommand, host: string, port: number, room: string): SyncSession {
    return new SyncSession(
      {
        username: cmd.username || 'Yotsuba', room, password: cmd.password || undefined,
        fileName: cmd.fileName || '', durationSec: cmd.durationSec || 0,
        isReady: cmd.isReady ?? true, position: cmd.position ?? 0, paused: cmd.paused ?? true,
        isReturn: cmd.isReturn,
      },
      {
        toServer: (m) => this.sendSyncplay(m),
        toBrowser: (m) => this.sendWs(m),
        joinParty: (member) =>
          this.board.join(
            { name: this.session?.settings.room || room, server: `${host}:${port}` },
            { ...member, identity: () => ({ avatarUrl: this.getAvatarUrl?.(this.userId), chatColor: this.getChatColor?.(this.userId), inApp: true }) }
          ),
      },
      nowSeconds
    );
  }

  handleBrowserMessage(raw: string) {
    const cmd = parseBrowserCommand(raw);
    if (!cmd) return;
    if (cmd.type === 'join') return void this.join(cmd);
    if (cmd.type === 'leave') return void this.disconnect();
    if (this.session) {
      dispatchBrowserCommand(this.session, cmd);
    }
  }

  private clearConnectTimer() {
    if (!this.connectTimer) return;
    clearTimeout(this.connectTimer);
    this.connectTimer = null;
  }

  private disconnect() {
    this.clearConnectTimer();
    this.handshakeDone = false;
    this.tlsUpgraded = false;
    this.currentHost = '';
    this.currentPort = 0;
    if (this.tcp) {
      this.tcp.removeAllListeners();
      this.tcp.on('error', () => undefined);
      this.tcp.destroy();
      this.tcp = null;
    }
    this.buffer = '';
    this.session?.close();
    this.session = null;
  }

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

/** Answers a function that ends every watch party connection and takes no new ones. */
export function attachSyncplayBridge(
  server: http.Server,
  sessions: SessionStore,
  board: PartyBoard = new PartyBoard(),
  profiles?: UserProfileStore,
  options?: SyncplayBridgeOptions
): () => void {
  const pages = new Map<string, SyncplayConnection>();
  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_WS_PAYLOAD_BYTES });
  const getChatColor = (userId: string) => profiles?.getPrefs(userId).chatColor;
  const getAvatarUrl = (userId: string) => profiles?.getAvatarUrl(userId);
  const getConfiguredServer = () => readLive(options?.configuredServer ?? '');

  server.on('upgrade', (req, socket, head) => {
    socket.on('error', () => socket.destroy());
    if (!getConfiguredServer() || !(req.url || '').startsWith('/api/ws/syncplay')) {
      socket.end('HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n');
      return;
    }
    if (!isAllowedUpgradeOrigin(req.headers.origin, req.headers.host)) {
      socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n', () => socket.destroy());
      return;
    }
    const sid = parseCookieHeader(req.headers.cookie)[SESSION_COOKIE];
    const session = sid ? sessions.get(sid) : null;
    if (!session) {
      socket.end('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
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
        getConfiguredServer,
        options?.acceptsAnyCertificate
      );
      ws.on('message', (data) => connection.handleBrowserMessage(data.toString('utf8')));
      ws.on('close', () => {
        clearInterval(sessionTimer);
        connection.close();
      });
      ws.on('error', () => ws.terminate());
    });
  });

  return () => {
    wss.close();
    // 1001 tells the page that the server goes away
    for (const ws of wss.clients) ws.close(1001);
  };
}
