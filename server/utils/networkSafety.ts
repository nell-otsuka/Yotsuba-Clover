import dns from 'node:dns';
import type net from 'node:net';
import { isIP } from 'node:net';

export type DnsAllLookup = (
  hostname: string,
  options: dns.LookupAllOptions,
  callback: (err: NodeJS.ErrnoException | null, addresses: dns.LookupAddress[]) => void
) => void;

type Ipv4Rule = (a: number, b: number, c: number) => boolean;

const BLOCKED_LOOPBACK_V4_RULES: readonly Ipv4Rule[] = [
  (a) => a === 0 || a === 127 || a >= 224,
  (a, b) => a === 169 && b === 254,
];

const BLOCKED_PRIVATE_V4_RULES: readonly Ipv4Rule[] = [
  (a) => a === 10,
  (a, b) => a === 100 && b >= 64 && b <= 127,
  (a, b) => a === 172 && b >= 16 && b <= 31,
  (a, b, c) => a === 192 && b === 0 && c === 0,
  (a, b) => a === 192 && b === 168,
  (a, b) => a === 198 && (b === 18 || b === 19),
];

const BLOCKED_HOSTS = new Set(['localhost', 'metadata.google.internal', 'metadata.goog']);

export function normalizeHostLiteral(host: string): string {
  return host.trim().replace(/^\[|\]$/g, '').replace(/\.$/, '').toLowerCase();
}

export function isBlockedLocalHost(host: string): boolean {
  return !host || BLOCKED_HOSTS.has(host) || host.endsWith('.localhost');
}

function isBlockedLoopbackIpv4(a: number, b: number, c: number): boolean {
  return BLOCKED_LOOPBACK_V4_RULES.some((rule) => rule(a, b, c));
}

function isBlockedPublicIpv4(a: number, b: number, c: number): boolean {
  return isBlockedLoopbackIpv4(a, b, c) || BLOCKED_PRIVATE_V4_RULES.some((rule) => rule(a, b, c));
}

function convertTrailingIpv4(addr: string): string | null {
  const lastColon = addr.lastIndexOf(':');
  const tail = lastColon !== -1 ? addr.slice(lastColon + 1) : '';
  if (!tail.includes('.')) return addr;
  const octets = tail.split('.').map(Number);
  if (octets.length !== 4 || octets.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return null;
  }
  const w1 = ((octets[0] << 8) | octets[1]).toString(16);
  const w2 = ((octets[2] << 8) | octets[3]).toString(16);
  return `${addr.slice(0, lastColon + 1)}${w1}:${w2}`;
}

function expandIpv6Words(ip: string): number[] | null {
  const zoneIdx = ip.indexOf('%');
  const base = (zoneIdx !== -1 ? ip.slice(0, zoneIdx) : ip).toLowerCase();
  const normalized = convertTrailingIpv4(base);
  if (!normalized) return null;

  const halves = normalized.split('::');
  if (halves.length > 2) return null;
  const left = halves[0] ? halves[0].split(':') : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  if (halves.length === 1 && left.length !== 8) return null;
  const missing = 8 - left.length - right.length;
  if (missing < 0) return null;
  const full = [...left, ...Array<string>(missing).fill('0'), ...right];
  const words = full.map((part) => Number.parseInt(part, 16));
  const valid = words.length === 8 && words.every((w) => Number.isInteger(w) && w >= 0 && w <= 0xffff);
  return valid ? words : null;
}

function isUnspecifiedOrLoopbackV6(words: number[]): boolean {
  return words.slice(0, 7).every((w) => w === 0) && (words[7] === 0 || words[7] === 1);
}

function hasZeroPrefix5(words: number[]): boolean {
  return words.slice(0, 5).every((w) => w === 0);
}

function embeddedIpv4Blocked(
  wordA: number,
  wordB: number,
  check: Ipv4Rule
): boolean {
  return check((wordA >> 8) & 0xff, wordA & 0xff, (wordB >> 8) & 0xff);
}

function isNat64Prefix(words: number[]): boolean {
  return words[0] === 0x0064 && words[1] === 0xff9b && words[2] === 0 && words[3] === 0 && words[4] === 0 && words[5] === 0;
}

function isBlockedSpecialV6Prefix(first: number): boolean {
  return (first & 0xfe00) === 0xfc00 || (first & 0xffc0) === 0xfe80 || (first & 0xffc0) === 0xfec0 || (first & 0xff00) === 0xff00;
}

function isBlockedPublicIpv6(ip: string): boolean {
  const words = expandIpv6Words(ip);
  if (!words) return true;
  if (isUnspecifiedOrLoopbackV6(words)) return true;
  if (hasZeroPrefix5(words) && words[5] === 0xffff) return true;
  if (hasZeroPrefix5(words) && words[5] === 0) return embeddedIpv4Blocked(words[6], words[7], isBlockedPublicIpv4);
  if (isNat64Prefix(words)) return embeddedIpv4Blocked(words[6], words[7], isBlockedPublicIpv4);
  if (words[0] === 0x2002) return embeddedIpv4Blocked(words[1], words[2], isBlockedPublicIpv4);
  return isBlockedSpecialV6Prefix(words[0]);
}

function isBlockedLoopbackIpv6(ip: string): boolean {
  const words = expandIpv6Words(ip);
  if (!words) return true;
  if (isUnspecifiedOrLoopbackV6(words)) return true;
  if (hasZeroPrefix5(words) && (words[5] === 0xffff || words[5] === 0)) {
    return embeddedIpv4Blocked(words[6], words[7], isBlockedLoopbackIpv4);
  }
  return (words[0] & 0xffc0) === 0xfe80 || (words[0] & 0xff00) === 0xff00;
}

/** Returns true if an IP targets private, loopback, link-local, CGNAT, metadata, unspecified, multicast, or mapped IPv6 ranges. */
export function isBlockedPublicIp(ip: string): boolean {
  const withoutZone = ip.trim().split('%')[0];
  const family = isIP(withoutZone);
  if (family === 4) {
    const octets = withoutZone.split('.').map(Number);
    return isBlockedPublicIpv4(octets[0], octets[1], octets[2]);
  }
  if (family === 6) return isBlockedPublicIpv6(withoutZone);
  return true;
}

/** Returns true if an IP targets loopback, unspecified, link-local, metadata, or multicast ranges. */
export function isBlockedLoopbackOrMetadataIp(ip: string): boolean {
  const family = isIP(ip);
  if (family === 4) {
    const octets = ip.split('.').map(Number);
    return isBlockedLoopbackIpv4(octets[0], octets[1], octets[2]);
  }
  if (family === 6) return isBlockedLoopbackIpv6(ip);
  return false;
}

export interface SafeDnsLookupOptions {
  isBlocked: (ip: string) => boolean;
  rejectAny?: boolean;
  rejectHost?: (host: string) => Error | null;
  emptyErrorMessage?: string;
  blockedError?: (message: string) => Error;
  blockedMessage?: string;
  resolve?: DnsAllLookup;
}

/** Connect-time DNS lookup that rejects or filters blocked addresses after resolution. */
export function createSafeDnsLookup(config: SafeDnsLookupOptions): net.LookupFunction {
  const resolve = config.resolve ?? dns.lookup;
  const makeError = config.blockedError ?? ((message: string) => new Error(message));
  const blockedMessage = config.blockedMessage ?? 'Blocked address';

  return (hostname, options, callback) => {
    const host = normalizeHostLiteral(hostname);
    const hostErr = config.rejectHost?.(host);
    if (hostErr) {
      callback(hostErr, '', 4);
      return;
    }
    const lookupOpts: dns.LookupAllOptions = {
      ...(options.family ? { family: options.family } : {}),
      ...(options.hints ? { hints: options.hints } : {}),
      all: true,
      verbatim: true,
    };
    resolve(host, lookupOpts, (err, addresses) => {
      if (err) {
        callback(err, '', 4);
        return;
      }
      const list = Array.isArray(addresses) ? addresses : [];
      if (list.length === 0) {
        callback(new Error(config.emptyErrorMessage ?? 'Could not resolve host'), '', 4);
        return;
      }
      const resolved = config.rejectAny
        ? (list.some((entry) => config.isBlocked(entry.address)) ? [] : list)
        : list.filter((entry) => !config.isBlocked(entry.address));
      if (resolved.length === 0) {
        callback(makeError(blockedMessage), '', 4);
        return;
      }
      if (options.all) {
        callback(null, resolved);
        return;
      }
      callback(null, resolved[0].address, resolved[0].family);
    });
  };
}
