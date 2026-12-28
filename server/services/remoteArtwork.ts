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
const PNG_SIGNATURE = Buffer.from('89504e470d0a1a0a', 'hex');
const JPEG_SIGNATURE = Buffer.from('ffd8ff', 'hex');
const NOT_AN_IMAGE = 'Remote artwork is not a PNG, JPEG, or WebP image';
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
  if (parsed.username || parsed.password) {
    throw new UnsafeRemoteUrlError('Remote artwork URL must not hold a password');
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

const SAFE_IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/avif'];

/** The type to pass a picture on with, or null for SVG and everything else that can run scripts. */
export function safeImageType(contentType: string | null): string | null {
  if (!contentType) return 'image/jpeg';
  const type = contentType.split(';')[0].trim().toLowerCase();
  if (type === 'image/jpg') return 'image/jpeg';
  return SAFE_IMAGE_TYPES.includes(type) ? type : null;
}

/** What the first bytes say a picture is, whatever its name or header claims. */
function detectImageType(buffer: Buffer): string | null {
  if (buffer.subarray(0, 8).equals(PNG_SIGNATURE)) return 'image/png';
  if (buffer.subarray(0, 3).equals(JPEG_SIGNATURE)) return 'image/jpeg';
  const isWebp =
    buffer.toString('latin1', 0, 4) === 'RIFF' && buffer.toString('latin1', 8, 12) === 'WEBP';
  return isWebp ? 'image/webp' : null;
}

function collectImageBody(
  res: http.IncomingMessage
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
      const buffer = Buffer.concat(chunks, total);
      const contentType = detectImageType(buffer);
      if (contentType) resolve({ buffer, contentType });
      else reject(new Error(NOT_AN_IMAGE));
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
  if (!normalizeArtworkContentType(typeof rawType === 'string' ? rawType : '')) {
    res.destroy();
    throw new Error(NOT_AN_IMAGE);
  }
  assertDeclaredLength(res);
  return collectImageBody(res);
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

/** Reads a base64 PNG, JPEG or WebP data URL of at most `maxBytes`, or null when it is none. */
export function parseDataUrlImage(
  dataUrl: unknown,
  maxBytes = MAX_UPLOAD_IMAGE_BYTES
): ImageBufferResult | null {
  if (typeof dataUrl !== 'string') return null;
  const match = dataUrl.match(/^data:image\/(?:png|jpeg|jpg|webp);base64,(.+)$/);
  if (!match) return null;
  const buffer = Buffer.from(match[1], 'base64');
  if (buffer.length > maxBytes) return null;
  const contentType = detectImageType(buffer);
  return contentType ? { buffer, contentType } : null;
}
