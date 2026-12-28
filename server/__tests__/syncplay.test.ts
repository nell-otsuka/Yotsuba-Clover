import http from 'node:http';
import net, { AddressInfo } from 'node:net';
import tls from 'node:tls';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { WebSocket } from 'ws';
import { SESSION_COOKIE } from '../middleware/auth.js';
import {
  attachSyncplayBridge,
  isAllowedSyncplayHost,
  isBlockedSyncplayIp,
  parseSyncplayAddress,
} from '../services/syncplayBridge.js';
import { SessionStore } from '../store/sessionStore.js';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

describe('Syncplay helpers', () => {
  it('parses Syncplay server host and port cleanly', () => {
    expect(parseSyncplayAddress('sync.example.com:8999')).toEqual({
      host: 'sync.example.com',
      port: 8999,
    });
    expect(parseSyncplayAddress('syncplay.pl')).toEqual({
      host: 'syncplay.pl',
      port: 8999,
    });
    expect(parseSyncplayAddress('[2001:db8::1]:9000')).toEqual({
      host: '2001:db8::1',
      port: 9000,
    });
  });

  it('rejects empty or invalid Syncplay server addresses instead of defaulting to syncplay.pl', () => {
    expect(parseSyncplayAddress('')).toBeNull();
    expect(parseSyncplayAddress('   ')).toBeNull();
    expect(parseSyncplayAddress(':8999')).toBeNull();
    expect(parseSyncplayAddress('example.com:')).toBeNull();
    expect(parseSyncplayAddress('example.com:0')).toBeNull();
    expect(parseSyncplayAddress('example.com:70000')).toBeNull();
    expect(parseSyncplayAddress('http://example.com:8999')).toBeNull();
    expect(parseSyncplayAddress('bad host:8999')).toBeNull();
    expect(parseSyncplayAddress('user@example.com:8999')).toBeNull();
  });

  it('blocks loopback, link-local, metadata, and mapped IPv6 targets unless configured', () => {
    expect(isBlockedSyncplayIp('127.0.0.1')).toBe(true);
    expect(isBlockedSyncplayIp('127.42.0.9')).toBe(true);
    expect(isBlockedSyncplayIp('0.0.0.0')).toBe(true);
    expect(isBlockedSyncplayIp('169.254.169.254')).toBe(true);
    expect(isBlockedSyncplayIp('::1')).toBe(true);
    expect(isBlockedSyncplayIp('::')).toBe(true);
    expect(isBlockedSyncplayIp('fe80::1')).toBe(true);
    expect(isBlockedSyncplayIp('::ffff:127.0.0.1')).toBe(true);
    expect(isBlockedSyncplayIp('::ffff:169.254.169.254')).toBe(true);
    expect(isBlockedSyncplayIp('::ffff:7f00:1')).toBe(true);
    expect(isBlockedSyncplayIp('100.64.10.5')).toBe(false);
    expect(isBlockedSyncplayIp('192.168.1.50')).toBe(false);
    expect(isBlockedSyncplayIp('8.8.8.8')).toBe(false);

    expect(isAllowedSyncplayHost('localhost')).toBe(false);
    expect(isAllowedSyncplayHost('sub.localhost')).toBe(false);
    expect(isAllowedSyncplayHost('127.0.0.1')).toBe(false);
    expect(isAllowedSyncplayHost('169.254.169.254')).toBe(false);
    expect(isAllowedSyncplayHost('metadata.google.internal')).toBe(false);
    expect(isAllowedSyncplayHost('syncplay.pl')).toBe(true);

    // Explicitly configured SYNCPLAY_SERVER continues to work (including loopback, LAN, Tailscale)
    expect(isAllowedSyncplayHost('127.0.0.1', '127.0.0.1:8999')).toBe(true);
    expect(isAllowedSyncplayHost('127.0.0.1', '127.0.0.1:8999', 8096)).toBe(false);
    expect(isAllowedSyncplayHost('100.88.12.34', '100.88.12.34:8999')).toBe(true);
    expect(isAllowedSyncplayHost('192.168.1.20', '192.168.1.20:8999')).toBe(true);
    expect(isAllowedSyncplayHost('169.254.169.254', '100.88.12.34:8999')).toBe(false);
  });
});

describe('Syncplay bridge hardening', () => {
  const servers: http.Server[] = [];
  const tcpServers: net.Server[] = [];
  const tempDirs: string[] = [];

  afterEach(async () => {
    for (const s of servers.splice(0)) {
      s.closeAllConnections();
      await new Promise((resolve) => s.close(resolve));
    }
    for (const t of tcpServers.splice(0)) {
      await new Promise((resolve) => t.close(resolve));
    }
    for (const d of tempDirs.splice(0)) {
      fs.rmSync(d, { recursive: true, force: true });
    }
  });

  async function startBridge(
    configuredServer?: string | (() => string),
    acceptsAnyCertificate?: () => boolean
  ) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yotsuba-bridge-'));
    tempDirs.push(dir);
    const sessions = new SessionStore(dir);
    const created = sessions.create({
      userId: 'u1',
      username: 'Mika',
      isAdmin: true,
      jellyfinToken: 'tok',
    });
    const server = http.createServer((_req, res) => res.end('ok'));
    servers.push(server);
    const closeBridge = attachSyncplayBridge(server, sessions, undefined, undefined, {
      configuredServer,
      acceptsAnyCertificate,
    });
    server.listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    const port = (server.address() as AddressInfo).port;
    const ws = new WebSocket(`ws://127.0.0.1:${port}/api/ws/syncplay`, {
      headers: { cookie: `${SESSION_COOKIE}=${created.sessionId}` },
    });
    await new Promise((resolve) => ws.once('open', resolve));
    const nextMessage = () =>
      new Promise<Record<string, unknown>>((resolve) => {
        ws.once('message', (data) => resolve(JSON.parse(data.toString('utf8'))));
      });
    const openPage = async () => {
      const page = new WebSocket(ws.url, {
        headers: { cookie: `${SESSION_COOKIE}=${created.sessionId}` },
      });
      await new Promise((resolve) => page.once('open', resolve));
      return page;
    };
    return { ws, nextMessage, openPage, closeBridge };
  }

  async function startFakeTcp(onConnect: (socket: net.Socket) => void) {
    const tcp = net.createServer(onConnect);
    tcpServers.push(tcp);
    tcp.listen(0, '127.0.0.1');
    await new Promise((resolve) => tcp.once('listening', resolve));
    return (tcp.address() as AddressInfo).port;
  }

  it('ends every connection when the server stops', async () => {
    let onLeave = () => undefined as void;
    const left = new Promise<void>((resolve) => (onLeave = resolve));
    const tcpPort = await startFakeTcp((sock) => {
      sock.on('error', () => undefined);
      sock.on('close', () => onLeave());
      sock.once('data', () => closeBridge());
    });
    const { ws, closeBridge } = await startBridge(`127.0.0.1:${tcpPort}`);
    const closed = new Promise((resolve) => ws.once('close', resolve));
    ws.send(JSON.stringify({ type: 'join', server: `127.0.0.1:${tcpPort}`, room: 'Test' }));
    expect(await closed).toBe(1001);
    await left;
  });

  it('drops the old connection of a page that comes back, and of no other page', async () => {
    const left: number[] = [];
    let count = 0;
    let onJoin = () => undefined as void;
    const tcpPort = await startFakeTcp((sock) => {
      const id = ++count;
      sock.on('close', () => left.push(id));
      sock.on('error', () => undefined);
      sock.once('data', () => onJoin());
    });
    const { ws, openPage } = await startBridge(`127.0.0.1:${tcpPort}`);
    const join = async (page: WebSocket, tabId: string) => {
      const joined = new Promise<void>((resolve) => (onJoin = resolve));
      page.send(
        JSON.stringify({ type: 'join', server: `127.0.0.1:${tcpPort}`, room: 'Test', tabId })
      );
      await joined;
    };
    await join(ws, 'a');
    const other = await openPage();
    await join(other, 'b');
    expect(left).toEqual([]);

    const closed = new Promise((resolve) => ws.once('close', resolve));
    const back = await openPage();
    await join(back, 'a');
    await closed;
    expect(left).toEqual([1]);
    expect(other.readyState).toBe(WebSocket.OPEN);
    expect(back.readyState).toBe(WebSocket.OPEN);
    other.close();
    back.close();
  });

  it('skips the certificate check only for the server of the host, as it is set right now', async () => {
    const options: tls.ConnectionOptions[] = [];
    const real = net.createConnection.bind(net);
    const tcpPort = await startFakeTcp((sock) => {
      sock.on('error', () => undefined);
      sock.once('data', () => sock.write('{"TLS":{"startTLS":"true"}}\r\n'));
    });
    vi.spyOn(net, 'createConnection').mockImplementation(((_target: unknown, done: () => void) =>
      real({ host: '127.0.0.1', port: tcpPort }, done)) as typeof net.createConnection);
    let onSecure = () => undefined as void;
    vi.spyOn(tls, 'connect').mockImplementation(((given: tls.ConnectionOptions) => {
      options.push(given);
      given.socket?.destroy();
      onSecure();
      return new net.Socket();
    }) as typeof tls.connect);

    const host = { server: 'own.example.com:8999', acceptsAny: false };
    const { ws } = await startBridge(() => host.server, () => host.acceptsAny);
    const checks = async (server: string) => {
      const secured = new Promise<void>((resolve) => (onSecure = resolve));
      ws.send(JSON.stringify({ type: 'join', server, room: 'Test' }));
      await secured;
      return options.at(-1)?.rejectUnauthorized;
    };
    expect(await checks('own.example.com:8999')).toBe(true);
    host.acceptsAny = true;
    expect(await checks('own.example.com:8999')).toBe(false);
    expect(await checks('own.example.com:9000')).toBe(true);
    expect(await checks('other.example.com:8999')).toBe(true);
    host.server = 'other.example.com:8999';
    expect(await checks('other.example.com:8999')).toBe(false);
    ws.close();
    vi.restoreAllMocks();
  });

  it('rejects malformed, null, and array server frames without crashing', async () => {
    for (const payload of ['null\r\n', '[]\r\n', 'not-json\r\n']) {
      const tcpPort = await startFakeTcp((sock) => {
        sock.once('data', () => sock.write(payload));
      });
      const { ws, nextMessage } = await startBridge(`127.0.0.1:${tcpPort}`);
      ws.send(JSON.stringify({ type: 'join', server: `127.0.0.1:${tcpPort}`, room: 'Test' }));
      const msg = await nextMessage();
      expect(msg.type).toBe('error');
      ws.close();
    }
  });

  it('disconnects with an error when the server exceeds the 64 KiB line buffer cap', async () => {
    const tcpPort = await startFakeTcp((sock) => {
      sock.once('data', () => {
        sock.write('x'.repeat(70 * 1024));
      });
    });
    const { ws, nextMessage } = await startBridge(`127.0.0.1:${tcpPort}`);
    ws.send(JSON.stringify({ type: 'join', server: `127.0.0.1:${tcpPort}`, room: 'Test' }));
    const msg = await nextMessage();
    expect(msg).toEqual({
      type: 'error',
      message: 'This server does not work with Syncplay. Check the address.',
    });
    ws.close();
  });

  it('blocks joining unconfigured loopback addresses and rejects empty server strings', async () => {
    const { ws, nextMessage } = await startBridge('syncplay.example.com:8999');
    ws.send(JSON.stringify({ type: 'join', server: '', room: 'Test' }));
    expect(await nextMessage()).toEqual({
      type: 'error',
      message: 'This is not a server address. Example: syncplay.pl:8999',
    });
    ws.send(JSON.stringify({ type: 'join', server: '127.0.0.1:8999', room: 'Test' }));
    expect(await nextMessage()).toEqual({
      type: 'error',
      message: 'This address is private. An admin can set it as the server in Settings.',
    });
    ws.close();
  });
});
