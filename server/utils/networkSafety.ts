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

/** The first words of ranges that lead to an IPv4 address, which is then in the words at `at`. */
const EMBEDDED_IPV4_PREFIXES: readonly { prefix: readonly number[]; at: number }[] = [
  { prefix: [0, 0, 0, 0, 0, 0], at: 6 }, // ::/96, IPv4-compatible
  { prefix: [0, 0, 0, 0, 0, 0xffff], at: 6 }, // ::ffff:0:0/96, IPv4-mapped
  { prefix: [0, 0, 0, 0, 0xffff, 0], at: 6 }, // ::ffff:0:0:0/96, translated
  { prefix: [0x0064, 0xff9b, 0, 0, 0, 0], at: 6 }, // 64:ff9b::/96, NAT64
  { prefix: [0x2002], at: 1 }, // 2002::/16, 6to4
];

/** Ranges that are never a server: they hide where they lead, or lead nowhere. */
const UNREACHABLE_V6_PREFIXES: readonly (readonly number[])[] = [
  [0x0064, 0xff9b, 0x0001], // 64:ff9b:1::/48, NAT64 of a local network
  [0x2001, 0], // 2001::/32, Teredo
  [0x0100, 0, 0, 0], // 100::/64, discard only
];

/** Where a cloud hands out its keys, inside a range that is fine otherwise. */
const METADATA_V6: readonly number[] = [0xfd00, 0x0ec2, 0, 0, 0, 0, 0, 0x0254];

function startsWithWords(words: number[], prefix: readonly number[]): boolean {
  return prefix.every((word, i) => words[i] === word);
}

function isUnreachableV6(words: number[]): boolean {
  return (
    isUnspecifiedOrLoopbackV6(words) ||
    UNREACHABLE_V6_PREFIXES.some((prefix) => startsWithWords(words, prefix))
  );
}

function embeddedIpv4Blocked(
  wordA: number,
  wordB: number,
  check: Ipv4Rule
): boolean {
  return check((wordA >> 8) & 0xff, wordA & 0xff, (wordB >> 8) & 0xff);
}

/** Whether the IPv4 address inside is blocked, or null when there is none. */
function checkEmbeddedIpv4(words: number[], check: Ipv4Rule): boolean | null {
  const found = EMBEDDED_IPV4_PREFIXES.find(({ prefix }) => startsWithWords(words, prefix));
  return found ? embeddedIpv4Blocked(words[found.at], words[found.at + 1], check) : null;
}

function isBlockedSpecialV6Prefix(first: number): boolean {
  return (first & 0xfe00) === 0xfc00 || (first & 0xffc0) === 0xfe80 || (first & 0xffc0) === 0xfec0 || (first & 0xff00) === 0xff00;
}

function isBlockedPublicIpv6(ip: string): boolean {
  const words = expandIpv6Words(ip);
  if (!words) return true;
  if (isUnreachableV6(words)) return true;
  // No public server says its IPv4 address this way
  if (startsWithWords(words, [0, 0, 0, 0, 0, 0xffff]) || startsWithWords(words, [0, 0, 0, 0, 0xffff, 0])) return true;
  return checkEmbeddedIpv4(words, isBlockedPublicIpv4) ?? isBlockedSpecialV6Prefix(words[0]);
}

function isBlockedLoopbackIpv6(ip: string): boolean {
  const words = expandIpv6Words(ip);
  if (!words) return true;
  if (isUnreachableV6(words)) return true;
  return (
    checkEmbeddedIpv4(words, isBlockedLoopbackIpv4) ??
    (startsWithWords(words, METADATA_V6) || (words[0] & 0xffc0) === 0xfe80 || (words[0] & 0xff00) === 0xff00)
  );
}

function isLinkLocalV6(ip: string): boolean {
  const words = expandIpv6Words(ip);
  return words !== null && (words[0] & 0xffc0) === 0xfe80;
}

const withoutZone = (ip: string): string => ip.trim().split('%')[0];

/** Returns true if an IP targets private, loopback, link-local, CGNAT, metadata, unspecified, multicast, or mapped IPv6 ranges. */
export function isBlockedPublicIp(ip: string): boolean {
  const address = withoutZone(ip);
  const family = isIP(address);
  if (family === 4) {
    const octets = address.split('.').map(Number);
    return isBlockedPublicIpv4(octets[0], octets[1], octets[2]);
  }
  if (family === 6) return isBlockedPublicIpv6(address);
  return true;
}

/** Returns true if an IP targets loopback, unspecified, link-local, metadata, or multicast ranges, or is no IP at all. */
export function isBlockedLoopbackOrMetadataIp(ip: string): boolean {
  const address = withoutZone(ip);
  const family = isIP(address);
  if (family === 4) {
    const octets = address.split('.').map(Number);
    return isBlockedLoopbackIpv4(octets[0], octets[1], octets[2]);
  }
  if (family === 6) return isBlockedLoopbackIpv6(address);
  return true;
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
    (config.resolve ?? dns.lookup)(host, lookupOpts, (err, addresses) => {
      if (err) {
        callback(err, '', 4);
        return;
      }
      const list = Array.isArray(addresses) ? addresses : [];
      if (list.length === 0) {
        callback(new Error(config.emptyErrorMessage ?? 'Could not resolve host'), '', 4);
        return;
      }
      // Computers in a local network also give an address that only works on the same cable
      const usable = list.filter((entry) => !isLinkLocalV6(entry.address));
      const resolved = config.rejectAny
        ? (usable.some((entry) => config.isBlocked(entry.address)) ? [] : usable)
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
