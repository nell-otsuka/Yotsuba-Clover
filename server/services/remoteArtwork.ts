import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import type { ArtworkOption } from './artworkFinder.js';
import { normalizeArtworkContentType } from '../store/artworkStore.js';
import {
  createSafeDnsLookup,
  type DnsAllLookup,
  isBlockedLocalHost,
  isBlockedPublicIp,
  normalizeHostLiteral,
} from '../utils/networkSafety.js';

const MAX_REMOTE_IMAGE_BYTES = 10 * 1024 * 1024;
const MAX_UPLOAD_IMAGE_BYTES = 6 * 1024 * 1024;
const MAX_IMAGE_REDIRECTS = 3;
const REMOTE_IMAGE_TIMEOUT_MS = 15_000;
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

export class UnsafeRemoteUrlError extends Error {}
export class ArtworkTooBigError extends Error {}

export interface ImageBufferResult {
  buffer: Buffer;
  contentType: string;
}

/** Builds the proxy URL for a Jellyfin item image slot. */
export function buildLibraryImageUrl(
  itemId: string,
  slot: 'Primary' | 'Backdrop',
  width: number,
  tag: string
): string {
  return `/api/library/image/${encodeURIComponent(itemId)}/${slot}?w=${width}&tag=${encodeURIComponent(tag)}`;
}

/** Artwork options with the list of sources to filter by. */
export function withProviders(images: ArtworkOption[]) {
  return { images, providers: [...new Set(images.map((image) => image.provider))] };
}

/** Returns true if an IP literal targets private, loopback, link-local, CGNAT, metadata, unspecified, multicast, or IPv4-mapped IPv6 ranges. */
export function isBlockedRemoteImageIp(ip: string): boolean {
  return isBlockedPublicIp(ip);
}

function rejectBlockedHost(host: string): Error | null {
  return isBlockedLocalHost(host)
    ? new UnsafeRemoteUrlError('Remote artwork host is not allowed')
    : null;
}

function validateRemoteImageUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new UnsafeRemoteUrlError('Invalid remote artwork URL');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new UnsafeRemoteUrlError('Remote artwork URL must use HTTP or HTTPS');
  }
  const host = normalizeHostLiteral(parsed.hostname);
  const hostError = rejectBlockedHost(host);
  if (hostError) throw hostError;

  const hostWithoutZone = host.split('%')[0];
  if (net.isIP(hostWithoutZone) !== 0 && isBlockedRemoteImageIp(hostWithoutZone)) {
    throw new UnsafeRemoteUrlError('Remote artwork address is not allowed');
  }
  return parsed;
}

/** Connect-time DNS lookup that resolves all records and rejects any blocked address. */
export function createSafeImageLookup(resolve?: DnsAllLookup): net.LookupFunction {
  return createSafeDnsLookup({
    isBlocked: isBlockedRemoteImageIp,
    rejectAny: true,
    rejectHost: rejectBlockedHost,
    emptyErrorMessage: 'Could not resolve remote artwork host',
    blockedError: (message) => new UnsafeRemoteUrlError(message),
    blockedMessage: 'Remote artwork address is not allowed',
    resolve,
  });
}

function requestImageHop(parsed: URL, signal: AbortSignal): Promise<http.IncomingMessage> {
  const isHttps = parsed.protocol === 'https:';
  const transport = isHttps ? https : http;
  const hostWithoutZone = normalizeHostLiteral(parsed.hostname).split('%')[0];
  const port = parsed.port ? Number(parsed.port) : isHttps ? 443 : 80;

  return new Promise<http.IncomingMessage>((resolve, reject) => {
    const req = transport.request(
      {
        hostname: hostWithoutZone,
        port,
        path: `${parsed.pathname}${parsed.search}`,
        method: 'GET',
        headers: { Host: parsed.host },
        agent: false,
        lookup: createSafeImageLookup(),
        signal,
        ...(isHttps && net.isIP(hostWithoutZone) === 0 ? { servername: hostWithoutZone } : {}),
      },
      (res) => resolve(res)
    );
    req.on('error', reject);
    req.end();
  });
}

function assertDeclaredLength(res: http.IncomingMessage): void {
  const contentLengthHeader = res.headers['content-length'];
  if (typeof contentLengthHeader !== 'string' || !contentLengthHeader) return;
  const declared = Number(contentLengthHeader);
  if (Number.isFinite(declared) && declared > MAX_REMOTE_IMAGE_BYTES) {
    res.destroy();
    throw new ArtworkTooBigError('Remote artwork exceeds maximum allowed size');
  }
}

function collectImageBody(
  res: http.IncomingMessage,
  contentType: string
): Promise<ImageBufferResult> {
  return new Promise<ImageBufferResult>((resolve, reject) => {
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
      if (settled) return;
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      if (buf.length === 0) return;
      total += buf.length;
      if (total > MAX_REMOTE_IMAGE_BYTES) {
        fail(new ArtworkTooBigError('Remote artwork exceeds maximum allowed size'));
        return;
      }
      chunks.push(buf);
    });
    res.on('error', (err) => fail(err instanceof Error ? err : new Error('Image stream failed')));
    res.on('aborted', () => fail(new Error('Remote artwork download was interrupted')));
    res.on('close', () => {
      if (!settled && !res.complete) {
        fail(new Error('Remote artwork download was interrupted'));
      }
    });
    res.on('end', () => {
      if (settled) return;
      settled = true;
      if (total === 0) {
        reject(new Error('Remote artwork file is empty'));
        return;
      }
      resolve({ buffer: Buffer.concat(chunks, total), contentType });
    });
  });
}

function readImageResponse(res: http.IncomingMessage): Promise<ImageBufferResult> {
  const status = res.statusCode ?? 0;
  if (status < 200 || status >= 300) {
    res.destroy();
    throw new Error(`Could not download image (${status})`);
  }
  const rawType = res.headers['content-type'];
  const contentType = normalizeArtworkContentType(typeof rawType === 'string' ? rawType : '');
  if (!contentType) {
    res.destroy();
    throw new Error('Remote artwork is not a PNG, JPEG, or WebP image');
  }
  assertDeclaredLength(res);
  return collectImageBody(res, contentType);
}

/** Downloads a remote artwork image with SSRF, DNS-rebinding, redirect, and size checks. */
export async function fetchImageBuffer(url: string): Promise<ImageBufferResult> {
  const signal = AbortSignal.timeout(REMOTE_IMAGE_TIMEOUT_MS);
  let currentUrl = url;
  for (let hop = 0; hop <= MAX_IMAGE_REDIRECTS; hop++) {
    const parsed = validateRemoteImageUrl(currentUrl);
    const attempt = await requestImageHop(parsed, signal);
    const status = attempt.statusCode ?? 0;
    if (!REDIRECT_STATUSES.has(status)) return readImageResponse(attempt);

    attempt.destroy();
    const rawLocation = attempt.headers.location;
    const location = Array.isArray(rawLocation) ? rawLocation[0] : rawLocation;
    if (!location) throw new Error(`Could not download image (${status})`);
    if (hop >= MAX_IMAGE_REDIRECTS) {
      throw new UnsafeRemoteUrlError('Too many redirects while downloading remote artwork');
    }
    currentUrl = new URL(location, parsed).toString();
  }
  throw new UnsafeRemoteUrlError('Too many redirects while downloading remote artwork');
}

/** Parses and validates a base64 PNG/JPEG/WebP data URL under the upload limit. */
export function parseDataUrlImage(dataUrl: string): ImageBufferResult | null {
  const match = dataUrl.match(/^data:(image\/(?:png|jpeg|jpg|webp));base64,(.+)$/);
  if (!match) return null;
  const contentType = normalizeArtworkContentType(match[1]);
  if (!contentType) return null;
  const buffer = Buffer.from(match[2], 'base64');
  if (buffer.length === 0 || buffer.length > MAX_UPLOAD_IMAGE_BYTES) return null;
  return { buffer, contentType };
}
