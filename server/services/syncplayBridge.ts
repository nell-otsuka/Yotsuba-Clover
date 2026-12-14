import http from 'node:http';
import net from 'node:net';
import tls from 'node:tls';
import { WebSocket, WebSocketServer } from 'ws';
import { SESSION_COOKIE } from '../middleware/auth.js';
import { SessionStore } from '../store/sessionStore.js';
import { ChatNames } from './chatNames.js';

export interface SyncplayPeer {
  username: string;
  isReady: boolean;
  fileName?: string;
  avatarUrl?: string;
}

interface BrowserCommand {
  type: 'join' | 'state' | 'ready' | 'chat' | 'file' | 'leave';
  server?: string;
  room?: string;
  username?: string;
  position?: number;
  paused?: boolean;
  doSeek?: boolean;
  isReady?: boolean;
  message?: string;
  fileName?: string;
  durationSec?: number;
}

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

const TEXT_FIELDS = ['server', 'room', 'username', 'message', 'fileName'] as const;
const NUMBER_FIELDS = ['position', 'durationSec'] as const;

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
  return cmd as unknown as BrowserCommand;
}

class SyncplaySessionBridge {
  private tcp: net.Socket | tls.TLSSocket | null = null;
  private buffer = '';
  private username = 'Yotsuba';
  private room = 'Watch Party';
  private fileName = '';
  private durationSec = 0;
  private ready = true;
  private lastPosition = 0;
  private lastPaused = true;
  private clientSeq = 0;
  private helloSent = false;
  private peers = new Map<string, SyncplayPeer>();

  constructor(
    private readonly ws: WebSocket,
    private readonly userId: string,
    private readonly names: ChatNames
  ) {}

  private sendWs(payload: Record<string, unknown>) {
    if (this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(payload));
    }
  }

  private sendSyncplay(payload: Record<string, unknown>) {
    if (this.tcp && !this.tcp.destroyed) {
      this.tcp.write(`${JSON.stringify(payload)}\r\n`);
    }
  }

  private emitPeers() {
    const peers = Array.from(this.peers.values(), (peer) => ({
      ...peer,
      avatarUrl: this.names.avatarFor(peer.username),
    }));
    this.sendWs({ type: 'peers', peers });
  }

  private sendHello() {
    if (this.helloSent) return;
    this.helloSent = true;
    this.sendSyncplay({
      Hello: {
        username: this.username,
        room: { name: this.room },
        version: '1.7.3',
        features: {
          sharedPlaylists: false,
          chat: true,
          featureList: true,
          readiness: true,
          managedRooms: false,
        },
      },
    });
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
      this.sendWs({ type: 'error', message: 'Could not connect to the room.' });
    });
    sock.on('close', () => {
      this.sendWs({ type: 'disconnected' });
    });
  }

  private handleServerLine(line: string) {
    let msg: Record<string, unknown>;
    try {
      msg = JSON.parse(line) as Record<string, unknown>;
    } catch {
      return;
    }

    // 1. STARTTLS negotiation
    if (msg.TLS && typeof msg.TLS === 'object') {
      const tlsReply = msg.TLS as { startTLS?: string };
      if (tlsReply.startTLS === 'true' && this.tcp instanceof net.Socket) {
        const rawSock = this.tcp;
        rawSock.removeAllListeners('data');
        rawSock.removeAllListeners('error');
        rawSock.removeAllListeners('close');
        const tlsSock = tls.connect(
          {
            socket: rawSock,
            rejectUnauthorized: false,
          },
          () => {
            this.sendHello();
          }
        );
        this.tcp = tlsSock;
        this.attachSocketListeners(tlsSock);
      } else {
        this.sendHello();
      }
      return;
    }

    // 2. Hello accepted
    if (msg.Hello && typeof msg.Hello === 'object') {
      const hello = msg.Hello as { username?: string; room?: { name?: string } };
      // The server may rename someone whose name is taken
      if (hello.username && hello.username !== this.username) {
        this.names.release(this.username, this.userId);
        this.username = hello.username;
        this.names.claim(this.username, this.userId);
      }
      if (hello.room?.name) this.room = hello.room.name;
      this.sendWs({ type: 'connected', username: this.username, room: this.room });
      if (this.fileName) {
        this.sendSyncplay({
          Set: { file: { name: this.fileName, duration: this.durationSec, size: 0 } },
        });
      }
      this.sendSyncplay({
        Set: { ready: { isReady: this.ready, manuallyInitiated: false } },
      });
      this.sendSyncplay({ List: null });
      return;
    }

    // 3. Peer list
    if (msg.List && typeof msg.List === 'object') {
      const rooms = msg.List as Record<
        string,
        Record<string, { isReady?: boolean; file?: { name?: string } }>
      >;
      const roomUsers = rooms[this.room] || Object.values(rooms)[0] || {};
      this.peers.clear();
      for (const [uname, info] of Object.entries(roomUsers)) {
        this.peers.set(uname, {
          username: uname,
          isReady: Boolean(info?.isReady),
          fileName: info?.file?.name,
        });
      }
      this.emitPeers();
      return;
    }

    // 4. Set events (user joined/left, ready change, file change)
    if (msg.Set && typeof msg.Set === 'object') {
      const setObj = msg.Set as {
        user?: Record<string, { event?: { joined?: boolean; left?: boolean }; file?: { name?: string } }>;
        ready?: { username?: string; isReady?: boolean };
      };
      if (setObj.user) {
        for (const [uname, details] of Object.entries(setObj.user)) {
          if (details.event?.left) {
            this.peers.delete(uname);
            this.sendWs({ type: 'system', text: `${uname} left the room` });
          } else if (details.event?.joined) {
            this.peers.set(uname, {
              username: uname,
              isReady: true,
              fileName: details.file?.name,
            });
            this.sendWs({ type: 'system', text: `${uname} joined the room` });
          } else if (details.file?.name) {
            const existing = this.peers.get(uname) || { username: uname, isReady: true };
            this.peers.set(uname, { ...existing, fileName: details.file.name });
          }
        }
        this.emitPeers();
      }
      if (setObj.ready?.username) {
        const uname = setObj.ready.username;
        const existing = this.peers.get(uname) || { username: uname, isReady: true };
        this.peers.set(uname, { ...existing, isReady: Boolean(setObj.ready.isReady) });
        this.emitPeers();
      }
      return;
    }

    // 5. Chat message
    if (msg.Chat && typeof msg.Chat === 'object') {
      const chat = msg.Chat as { username?: string; message?: string };
      if (chat.message) {
        const username = chat.username || 'Guest';
        this.sendWs({
          type: 'chat',
          username,
          message: chat.message,
          avatarUrl: this.names.avatarFor(username),
        });
      }
      return;
    }

    // 6. State heartbeat & playback sync
    if (msg.State && typeof msg.State === 'object') {
      const st = msg.State as {
        playstate?: {
          position?: number;
          paused?: boolean;
          doSeek?: boolean;
          setBy?: string | null;
        };
        ping?: { latencyCalculation?: number };
        ignoringOnTheFly?: { server?: number; client?: number };
      };

      const ps = st.playstate;
      if (ps && ps.setBy && ps.setBy !== this.username) {
        this.lastPosition = Number(ps.position ?? this.lastPosition);
        this.lastPaused = Boolean(ps.paused);
        this.sendWs({
          type: 'state',
          position: this.lastPosition,
          paused: this.lastPaused,
          doSeek: Boolean(ps.doSeek),
          setBy: ps.setBy,
        });
      }

      // Always respond to Syncplay ping to keep connection alive
      const reply: Record<string, unknown> = {
        playstate: {
          position: this.lastPosition,
          paused: this.lastPaused,
          doSeek: false,
        },
        ping: {
          latencyCalculation: st.ping?.latencyCalculation,
          clientLatencyCalculation: Date.now() / 1000,
          clientRtt: 0.02,
        },
      };
      if (st.ignoringOnTheFly?.server !== undefined) {
        reply.ignoringOnTheFly = { server: st.ignoringOnTheFly.server };
      }
      this.sendSyncplay({ State: reply });
    }
  }

  handleBrowserMessage(raw: string) {
    const cmd = parseBrowserCommand(raw);
    if (!cmd) return;

    if (cmd.type === 'join') {
      this.close();
      this.names.release(this.username, this.userId);
      this.username = cmd.username || 'Yotsuba';
      this.names.claim(this.username, this.userId);
      this.room = cmd.room || 'Watch Party';
      this.fileName = cmd.fileName || '';
      this.durationSec = Number(cmd.durationSec || 0);
      this.ready = cmd.isReady ?? true;
      this.helloSent = false;

      const { host, port } = parseSyncplayAddress(cmd.server || '');
      const sock = net.createConnection({ host, port }, () => {
        // Attempt Syncplay STARTTLS negotiation first
        this.sendSyncplay({ TLS: { startTLS: 'send' } });
      });
      this.tcp = sock;
      this.attachSocketListeners(sock);
      return;
    }

    if (cmd.type === 'leave') {
      this.close();
      return;
    }

    if (cmd.type === 'state') {
      this.lastPosition = Number(cmd.position ?? this.lastPosition);
      this.lastPaused = Boolean(cmd.paused);
      this.clientSeq += 1;
      this.sendSyncplay({
        State: {
          playstate: {
            position: this.lastPosition,
            paused: this.lastPaused,
            doSeek: Boolean(cmd.doSeek),
            setBy: this.username,
          },
          ignoringOnTheFly: { client: this.clientSeq },
        },
      });
      return;
    }

    if (cmd.type === 'ready') {
      this.ready = Boolean(cmd.isReady);
      this.sendSyncplay({
        Set: { ready: { isReady: this.ready, manuallyInitiated: true } },
      });
      return;
    }

    if (cmd.type === 'file' && cmd.fileName) {
      this.fileName = cmd.fileName;
      this.durationSec = Number(cmd.durationSec || 0);
      this.sendSyncplay({
        Set: { file: { name: this.fileName, duration: this.durationSec, size: 0 } },
      });
      return;
    }

    if (cmd.type === 'chat' && cmd.message?.trim()) {
      this.sendSyncplay({ Chat: cmd.message.trim() });
    }
  }

  close() {
    if (this.tcp) {
      this.tcp.destroy();
      this.tcp = null;
    }
    this.buffer = '';
    this.peers.clear();
  }

  /** The page left: drops the connection and frees the chat name. */
  leave() {
    this.close();
    this.names.release(this.username, this.userId);
  }
}

export function attachSyncplayBridge(server: http.Server, sessions: SessionStore) {
  const wss = new WebSocketServer({ noServer: true });
  const names = new ChatNames();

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
      const bridge = new SyncplaySessionBridge(ws, session.userId, names);
      ws.on('message', (data) => bridge.handleBrowserMessage(data.toString('utf8')));
      ws.on('close', () => bridge.leave());
      ws.on('error', () => ws.terminate());
    });
  });
}
