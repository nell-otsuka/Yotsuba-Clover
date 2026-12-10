import { execFile } from 'node:child_process';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { JellyfinClient } from '../services/jellyfinClient.js';
import { QbitClient } from '../services/qbitClient.js';
import { SeerrClient } from '../services/seerrClient.js';
import { ServiceKeyLoader } from '../services/serviceKeyLoader.js';
import { SystemService } from '../services/systemService.js';

vi.mock('node:child_process', () => ({ execFile: vi.fn(), execFileSync: vi.fn() }));

type Callback = (err: Error | null, result?: { stdout: string }) => void;
type Reply = Error | string;

const CONNECTED = JSON.stringify({ public_ip: '203.0.113.7', city: 'Oslo', country: 'Norway' });

/** Answers VPN lookups in order, repeating the last reply. Restarts always succeed. */
function vpnReplies(...replies: Reply[]) {
  vi.mocked(execFile).mockImplementation(((_cmd: string, args: string[], _o: unknown, cb: Callback) => {
    if (args[0] === 'compose') return cb(null, { stdout: '' });
    const reply = replies.length > 1 ? replies.shift()! : replies[0];
    if (reply instanceof Error) cb(reply);
    else cb(null, { stdout: reply });
  }) as unknown as typeof execFile);
}

describe('VPN health', () => {
  const service = new SystemService(
    {
      homeserverRoot: '.',
      storagePath: '.',
      dockerComposeProject: 'test',
      seerrUrl: '',
      qbitUrl: '',
      sonarrUrl: '',
      radarrUrl: '',
      prowlarrUrl: '',
      bazarrUrl: '',
    },
    { ping: async () => true, getBaseUrl: () => '' } as unknown as JellyfinClient,
    { ping: async () => ({ ok: true }) } as unknown as SeerrClient,
    { ping: async () => ({ ok: true }), getTransferInfo: async () => null } as unknown as QbitClient,
    { getKeys: () => ({}) } as unknown as ServiceKeyLoader
  );
  const vpnCard = async () => (await service.getStatus()).services.find((s) => s.id === 'gluetun');

  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}')));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('is healthy when the VPN reports a public address', async () => {
    vpnReplies(CONNECTED);
    expect(await vpnCard()).toMatchObject({ status: 'healthy', metric: 'WireGuard' });
    expect((await service.getStatus()).allHealthy).toBe(true);
  });

  it.each([
    ['the check fails', new Error('container is not running')],
    ['there is no public address', JSON.stringify({ public_ip: '' })],
  ])('warns when %s', async (_name, reply) => {
    vpnReplies(reply);
    expect(await vpnCard()).toMatchObject({ status: 'warning', metric: 'Offline' });
    expect((await service.getStatus()).allHealthy).toBe(false);
  });

  it('waits for the tunnel to return after switching', async () => {
    vi.useFakeTimers();
    vpnReplies(new Error('starting'), JSON.stringify({ public_ip: '' }), CONNECTED);
    const result = service.switchVpnNode();
    await vi.advanceTimersByTimeAsync(4000);
    expect(await result).toEqual({ vpnNode: 'Oslo, Norway' });
  });

  it('reports a failed switch when the tunnel stays down', async () => {
    vi.useFakeTimers();
    vpnReplies(new Error('down'));
    const result = expect(service.switchVpnNode()).rejects.toThrow('has not reconnected');
    await vi.advanceTimersByTimeAsync(20_000);
    await result;
  });
});
