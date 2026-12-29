import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import {
  createSafeDnsLookup,
  type DnsAllLookup,
  isBlockedLocalHost,
  isBlockedLoopbackOrMetadataIp,
  isBlockedPublicIp,
  normalizeHostLiteral,
} from '../../utils/networkSafety.js';

const MAX_TORRENT_BYTES = 10 * 1024 * 1024;
const TORRENT_TIMEOUT_MS = 30_000;

export interface TorrentHopResponse {
  status: number;
  location: string | null;
  blob: () => Promise<Blob>;
}

export type ExternalTorrentRequester = (
  url: URL,
  refusal: string,
  signal: AbortSignal
) => Promise<TorrentHopResponse>;

/** Whether it is another device or container of the host, not this computer or the keys of a cloud. */
export function isInOwnNetwork(url: URL): boolean {
  const host = normalizeHostLiteral(url.hostname);
  if (isBlockedLocalHost(host)) return false;
  if (net.isIP(host) === 0) return !host.includes('.');
  return isBlockedPublicIp(host) && !isBlockedLoopbackOrMetadataIp(host);
}

/** Validates that a non-Prowlarr torrent URL uses HTTP(S) without credentials or local/private targets. */
export function assertSafeExternalTorrentUrl(url: URL, refusal: string): void {
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error(refusal);
  }
  if (url.username || url.password) {
    throw new Error(refusal);
  }
  const host = normalizeHostLiteral(url.hostname);
  if (isBlockedLocalHost(host)) {
    throw new Error(refusal);
  }
  const hostWithoutZone = host.split('%')[0];
  if (net.isIP(hostWithoutZone) !== 0 && isBlockedPublicIp(hostWithoutZone)) {
    throw new Error(refusal);
  }
}

/** Connect-time DNS lookup rejecting loopback, private, link-local, metadata, and mapped addresses. */
export function createSafeTorrentLookup(
  refusal: string,
  resolve?: DnsAllLookup
): net.LookupFunction {
  return createSafeDnsLookup({
    isBlocked: isBlockedPublicIp,
    rejectAny: true,
    rejectHost: (host) => (isBlockedLocalHost(host) ? new Error(refusal) : null),
    emptyErrorMessage: refusal,
    blockedError: () => new Error(refusal),
    blockedMessage: refusal,
    resolve,
  });
}

/** Reads a Fetch API Response body into a Blob while enforcing a strict maximum byte size. */
export async function readBoundedResponseBlob(
  res: Response,
  refusal: string,
  maxBytes = MAX_TORRENT_BYTES
): Promise<Blob> {
  const declared = Number(res.headers.get('content-length') ?? '0');
  if (Number.isFinite(declared) && declared > maxBytes) {
    await res.body?.cancel();
    throw new Error(refusal);
  }
  if (!res.body) return new Blob();

  const reader = res.body.getReader();
  const chunks: Buffer[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        throw new Error(refusal);
      }
      chunks.push(Buffer.from(value));
    }
  } finally {
    reader.releaseLock();
  }
  return new Blob([Buffer.concat(chunks)]);
}

function readBoundedIncomingStream(
  res: http.IncomingMessage,
  refusal: string,
  maxBytes: number
): Promise<Blob> {
  const declared = Number(res.headers['content-length'] ?? '0');
  if (Number.isFinite(declared) && declared > maxBytes) {
    res.destroy();
    return Promise.reject(new Error(refusal));
  }
  return new Promise<Blob>((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    let settled = false;
    const fail = (err: Error) => {
      if (settled) return;
      settled = true;
      res.destroy();
      reject(err);
    };
    res.on('data', (chunk: Buffer | string) => {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      total += buf.length;
      if (total > maxBytes) {
        fail(new Error(refusal));
        return;
      }
      chunks.push(buf);
    });
    res.on('end', () => {
      if (settled) return;
      settled = true;
      resolve(new Blob([Buffer.concat(chunks)]));
    });
    res.on('error', () => fail(new Error(refusal)));
  });
}

/** Performs one HTTP(S) hop to a validated external torrent host with connect-time DNS pinning. */
export function requestExternalTorrentHop(
  url: URL,
  refusal: string,
  signal: AbortSignal = AbortSignal.timeout(TORRENT_TIMEOUT_MS)
): Promise<TorrentHopResponse> {
  assertSafeExternalTorrentUrl(url, refusal);
  const isHttps = url.protocol === 'https:';
  const transport = isHttps ? https : http;
  const hostWithoutZone = normalizeHostLiteral(url.hostname).split('%')[0];
  const port = url.port ? Number(url.port) : isHttps ? 443 : 80;

  return new Promise<TorrentHopResponse>((resolve, reject) => {
    const req = transport.request(
      {
        hostname: hostWithoutZone,
        port,
        path: `${url.pathname}${url.search}`,
        method: 'GET',
        headers: { Host: url.host },
        agent: false,
        lookup: createSafeTorrentLookup(refusal),
        signal,
        ...(isHttps && net.isIP(hostWithoutZone) === 0 ? { servername: hostWithoutZone } : {}),
      },
      (res) => {
        const status = res.statusCode ?? 0;
        const rawLocation = res.headers.location;
        const location = Array.isArray(rawLocation) ? (rawLocation[0] ?? null) : (rawLocation ?? null);
        if (status < 200 || status >= 300) {
          res.destroy();
          resolve({ status, location, blob: () => Promise.resolve(new Blob()) });
          return;
        }
        resolve({
          status,
          location,
          blob: () => readBoundedIncomingStream(res, refusal, MAX_TORRENT_BYTES),
        });
      }
    );
    req.on('error', (err) => {
      console.warn('[downloads] a torrent site did not answer:', err.message);
      reject(new Error(refusal));
    });
    req.end();
  });
}
