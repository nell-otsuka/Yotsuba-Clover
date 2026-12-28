import dns from 'node:dns';
import type net from 'node:net';
import { isIP } from 'node:net';
import {
  createSafeDnsLookup,
  isBlockedLocalHost,
  isBlockedPublicIp,
  normalizeHostLiteral,
} from '../../utils/networkSafety.js';

const DEFAULT_SYNCPLAY_PORT = 8999;

const SAFE_HOST_RE = /^[a-z0-9._:-]+$/i;

export interface SyncplayAddress {
  host: string;
  port: number;
}

function parsePort(portStr: string): number | null {
  if (!/^\d+$/.test(portStr)) return null;
  const portNum = Number(portStr);
  if (!Number.isInteger(portNum) || portNum <= 0 || portNum > 65535) return null;
  return portNum;
}

function parseBracketedIpv6(authority: string): SyncplayAddress | null {
  const closeBracket = authority.indexOf(']');
  if (closeBracket <= 1) return null;
  const host = authority.slice(1, closeBracket);
  if (isIP(host) !== 6) return null;
  const rest = authority.slice(closeBracket + 1);
  if (!rest) return { host, port: DEFAULT_SYNCPLAY_PORT };
  if (!rest.startsWith(':')) return null;
  const port = parsePort(rest.slice(1));
  return port === null ? null : { host, port };
}

function parseHostAndPort(authority: string): SyncplayAddress | null {
  const firstColon = authority.indexOf(':');
  const lastColon = authority.lastIndexOf(':');
  if (firstColon !== -1 && firstColon !== lastColon) {
    return isIP(authority) === 6 ? { host: authority, port: DEFAULT_SYNCPLAY_PORT } : null;
  }
  if (lastColon > 0) {
    const host = authority.slice(0, lastColon);
    if (!host || !SAFE_HOST_RE.test(host)) return null;
    const port = parsePort(authority.slice(lastColon + 1));
    return port === null ? null : { host, port };
  }
  if (lastColon === 0 || !SAFE_HOST_RE.test(authority)) return null;
  return { host: authority, port: DEFAULT_SYNCPLAY_PORT };
}

export function parseSyncplayAddress(raw: string): SyncplayAddress | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const withoutScheme = trimmed.replace(/^syncplay:\/\//i, '');
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(withoutScheme)) return null;
  const authority = withoutScheme.replace(/\/.*$/, '');
  if (!authority || /[\s@?#]/.test(authority)) return null;
  return authority.startsWith('[') ? parseBracketedIpv6(authority) : parseHostAndPort(authority);
}

/** Returns true if an IP literal targets private, loopback, link-local, CGNAT, metadata, unspecified, or multicast ranges. */
export function isBlockedSyncplayIp(ip: string): boolean {
  return isBlockedPublicIp(ip);
}

export function isConfiguredSyncplayServer(
  host: string,
  port: number,
  configuredServer?: string
): boolean {
  if (!configuredServer) return false;
  const parsed = parseSyncplayAddress(configuredServer);
  if (!parsed) return false;
  return port === parsed.port && normalizeHostLiteral(host) === normalizeHostLiteral(parsed.host);
}

/** Guards against connecting to loopback, link-local, or cloud metadata hosts unless explicitly configured. */
export function isAllowedSyncplayHost(
  host: string,
  configuredServer?: string,
  port = DEFAULT_SYNCPLAY_PORT
): boolean {
  if (isConfiguredSyncplayServer(host, port, configuredServer)) return true;
  const normalized = normalizeHostLiteral(host);
  if (isBlockedLocalHost(normalized)) return false;
  if (isIP(normalized) !== 0) {
    return !isBlockedSyncplayIp(normalized);
  }
  return true;
}

const BLOCKED_MESSAGE = 'Blocked Syncplay server address';

const filteredLookup = createSafeDnsLookup({
  isBlocked: isBlockedSyncplayIp,
  rejectAny: true,
  rejectHost: (host) => (isBlockedLocalHost(host) ? new Error(BLOCKED_MESSAGE) : null),
  blockedMessage: BLOCKED_MESSAGE,
});

/** Returns true when an upgrade Origin header is absent or matches the request Host header. */
export function isAllowedUpgradeOrigin(origin: string | undefined, host: string | undefined): boolean {
  if (!origin) return true;
  try {
    return new URL(origin).host.toLowerCase() === String(host ?? '').toLowerCase();
  } catch {
    return false;
  }
}

export function createSyncplayLookup(isConfigured: boolean): net.LookupFunction {
  if (isConfigured) {
    return (hostname, options, callback) => {
      dns.lookup(hostname, options, callback);
    };
  }
  return filteredLookup;
}
