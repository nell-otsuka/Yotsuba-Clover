import type dns from 'node:dns';
import net from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import nodeDns from 'node:dns';
import { createSyncplayLookup } from '../services/syncplay/syncplayAddress.js';
import { isBlockedLoopbackOrMetadataIp, isBlockedPublicIp } from '../utils/networkSafety.js';

describe('addresses a server must not open', () => {
  it.each([
    '::ffff:127.0.0.1',
    '::127.0.0.1',
    '::ffff:0:a9fe:a9fe',
    '64:ff9b::127.0.0.1',
    '64:ff9b::a9fe:a9fe',
    '64:ff9b:1::1',
    '2002:7f00:1::',
    '2002:a9fe:a9fe::1',
    '2001:0:4136:e378:8000:63bf:3fff:fdd2',
    '100::1',
    'fd00:ec2::254',
    'fe80::1%eth0',
    ' ::1 ',
    '127.0.0.1%x',
  ])('knows the way to this computer in %s', (ip) => {
    expect(isBlockedLoopbackOrMetadataIp(ip)).toBe(true);
    expect(isBlockedPublicIp(ip)).toBe(true);
  });

  it('refuses what is no address', () => {
    for (const text of ['', 'localhost', '127.1', '0x7f000001', '::g']) {
      expect(isBlockedLoopbackOrMetadataIp(text), text).toBe(true);
    }
  });

  it('keeps private networks open for Syncplay only', () => {
    for (const ip of ['64:ff9b::c0a8:132', '2002:c0a8:132::1', 'fd12::1']) {
      expect(isBlockedLoopbackOrMetadataIp(ip), ip).toBe(false);
      expect(isBlockedPublicIp(ip), ip).toBe(true);
    }
  });

  it('lets public servers through, also behind a translated address', () => {
    for (const ip of ['2606:4700::1111', '64:ff9b::101:101', '2002:101:101::1', '2001:db9::1']) {
      expect(isBlockedLoopbackOrMetadataIp(ip), ip).toBe(false);
      expect(isBlockedPublicIp(ip), ip).toBe(false);
    }
  });
});

describe('names of Syncplay servers', () => {
  afterEach(() => vi.restoreAllMocks());

  const resolveTo = (...addresses: string[]) =>
    vi.spyOn(nodeDns, 'lookup').mockImplementation(((
      _host: string,
      _options: dns.LookupAllOptions,
      done: (err: null, found: dns.LookupAddress[]) => void
    ) => done(null, addresses.map((address) => ({ address, family: net.isIP(address) })))) as unknown as typeof nodeDns.lookup);

  const look = (host: string, allowConfigured = false) =>
    new Promise<string>((resolve, reject) => {
      createSyncplayLookup(allowConfigured)(host, { all: false }, (err, address) =>
        err ? reject(err) : resolve(String(address))
      );
    });

  it('refuses a name when only one of its addresses leads to this computer', async () => {
    resolveTo('2606:4700::1111', '127.0.0.1');
    await expect(look('sync.example.com')).rejects.toThrow('Blocked Syncplay server address');
  });

  it('skips link-local addresses for public servers and blocks unconfigured private ULA addresses', async () => {
    resolveTo('fe80::1', '2606:4700::1111');
    await expect(look('player.example.com')).resolves.toBe('2606:4700::1111');
    resolveTo('fe80::1', 'fd12::1');
    await expect(look('player.example.com')).rejects.toThrow('Blocked Syncplay server address');
    await expect(look('player.example.com', true)).resolves.toBeDefined();
    resolveTo('fe80::1');
    await expect(look('player.example.com')).rejects.toThrow('Blocked Syncplay server address');
  });

  it('refuses local names without asking for their address', async () => {
    const lookup = resolveTo('2606:4700::1111');
    await expect(look('app.localhost')).rejects.toThrow('Blocked Syncplay server address');
    expect(lookup).not.toHaveBeenCalled();
    await expect(look('sync.example.com')).resolves.toBe('2606:4700::1111');
  });
});
