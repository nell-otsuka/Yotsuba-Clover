import net from 'node:net';
import { parseSyncplayAddress } from '../syncplayBridge.js';

const PROBE_TIMEOUT_MS = 3500;

/** Asks a Syncplay server for an answer. An open port alone can also be a proxy without a server. */
export function probeSyncplay(address: string): Promise<{ ok: boolean; latencyMs: number }> {
  const start = Date.now();
  const target = parseSyncplayAddress(address);
  if (!target) return Promise.resolve({ ok: false, latencyMs: 0 });
  return new Promise((resolve) => {
    const socket = net.createConnection(target);
    const finish = (ok: boolean) => {
      socket.destroy();
      resolve({ ok, latencyMs: Date.now() - start });
    };
    socket.setTimeout(PROBE_TIMEOUT_MS, () => finish(false));
    socket.once('connect', () => socket.write('{"TLS": {"startTLS": "send"}}\r\n'));
    socket.once('data', () => finish(true));
    socket.once('error', () => finish(false));
    socket.once('close', () => finish(false));
  });
}
