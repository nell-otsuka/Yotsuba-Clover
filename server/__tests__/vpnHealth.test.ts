import { readDiskSpace } from '../utils/diskSpace.js';
import { execFile } from 'node:child_process';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { JellyfinClient } from '../services/jellyfinClient.js';
import { QbitClient } from '../services/qbitClient.js';
import { SeerrClient } from '../services/seerrClient.js';
import { ServiceKeyLoader } from '../services/serviceKeyLoader.js';
import { SystemService } from '../services/systemService.js';
import { VpnService } from '../services/vpnService.js';

vi.mock('node:child_process', () => ({ execFile: vi.fn(), execFileSync: vi.fn() }));

type Callback = (err: Error | null, result?: { stdout: string }) => void;
type Reply = Error | string;

const CONNECTED = JSON.stringify({ public_ip: '203.0.113.7', city: 'Oslo', country: 'Norway' });

/** Answers VPN lookups in order, repeating the last reply. Restarts always succeed. */
function vpnReplies(...replies: Reply[]) {
  vi.mocked(execFile).mockImplementation(((
    _cmd: string,
    args: string[],
    _o: unknown,
    cb: Callback
  ) => {
    if (args[0] === 'restart' || args[0] === 'version') return cb(null, { stdout: '' });
    const reply = replies.length > 1 ? replies.shift()! : replies[0];
    if (reply instanceof Error) cb(reply);
    else cb(null, { stdout: reply });
  }) as unknown as typeof execFile);
}

describe('VPN health', () => {
  let vpn: VpnService;
  let service: SystemService;
  const vpnCard = async () => (await service.getStatus()).services.find((s) => s.id === 'gluetun');

  beforeEach(() => {
    vpn = new VpnService({ gluetunContainer: 'test-gluetun-1', qbitContainer: 'test-qbittorrent-1', gluetunUrl: '', gluetunApiKey: '' });
    service = new SystemService(
      {
        readSpace: () => readDiskSpace('.'),
        services: {
          seerrUrl: '',
          qbitUrl: '',
          sonarrUrl: '',
          radarrUrl: '',
          prowlarrUrl: '',
          bazarrUrl: '',
          syncplayServer: '',
        },
      },
      { ping: async () => true, getBaseUrl: () => '' } as unknown as JellyfinClient,
      {
        ping: async () => ({ ok: true }),
        hasSonarrSeasons: async () => true,
      } as unknown as SeerrClient,
      {
        ping: async () => ({ ok: true }),
        getTorrents: async () => [], getTransferInfo: async () => null,
      } as unknown as QbitClient,
      { getKeys: () => ({}), ensureKeys: async () => ({}) } as unknown as ServiceKeyLoader,
      vpn
    );
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('{}'))
    );
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('is healthy when the VPN reports a public address', async () => {
    vpnReplies(CONNECTED);
    expect(await vpnCard()).toMatchObject({
      status: 'healthy',
      detail: 'Oslo, Norway (203.0.113.7)',
    });
  });

  it.each([
    ['the check fails', new Error('container is not running')],
    ['there is no public address', JSON.stringify({ public_ip: '' })],
  ])('warns when %s', async (_name, reply) => {
    vpnReplies(reply);
    expect(await vpnCard()).toMatchObject({
      status: 'warning',
      detail: 'Not connected to the VPN',
    });
    expect((await service.getStatus()).isVpnDown).toBe(true);
  });

  it.each([
    [
      'Docker is not installed',
      Object.assign(new Error('spawn docker ENOENT'), { code: 'ENOENT' }),
    ],
    [
      'Docker refuses access',
      new Error('permission denied while trying to connect to the docker API'),
    ],
    ['a proxy blocks the check', new Error('<h1>403 Forbidden</h1>')],
  ])('knows of no VPN when %s', async (_name, reply) => {
    vpnReplies(reply);
    const status = await service.getStatus();
    expect(status.services.find((s) => s.id === 'gluetun')).toBeUndefined();
    expect(status).toMatchObject({ canSwitchVpn: false, vpnNode: null });
  });

  it('keeps a VPN it has seen in the list while Docker does not answer', async () => {
    vpnReplies(CONNECTED);
    await service.getStatus();
    vpnReplies(Object.assign(new Error('spawn docker ENOENT'), { code: 'ENOENT' }));
    expect(await vpnCard()).toMatchObject({ status: 'unknown' });
  });

  it('does not call it offline when the check itself fails', async () => {
    vpnReplies(new Error('wget: server returned error: 401'));
    expect(await vpnCard()).toMatchObject({
      status: 'unknown',
      detail: 'Does not say if it is connected',
    });
  });

  it('knows of no VPN when the container does not exist', async () => {
    vpnReplies(new Error('No such container: test-gluetun-1'));
    expect(await vpn.getStatus()).toBeNull();
  });

  describe('with the address of the VPN service', () => {
    const createDirect = () =>
      new VpnService({
        gluetunContainer: 'test-gluetun-1', qbitContainer: 'test-qbittorrent-1',
        gluetunUrl: 'http://gluetun:8000',
        gluetunApiKey: 'secret',
      });

    it('is checked without Docker', async () => {
      vi.mocked(execFile).mockImplementation(((
        _c: string,
        _a: string[],
        _o: unknown,
        cb: Callback
      ) =>
        cb(
          Object.assign(new Error('spawn docker ENOENT'), { code: 'ENOENT' })
        )) as unknown as typeof execFile);
      const fetchMock = vi.fn(async () => new Response(CONNECTED));
      vi.stubGlobal('fetch', fetchMock);
      const direct = createDirect();
      expect(await direct.getStatus()).toMatchObject({ status: 'healthy', canSwitch: false });
      expect(await direct.getStatus()).toMatchObject({ status: 'healthy', canSwitch: false });
      expect(fetchMock).toHaveBeenCalledWith(
        'http://gluetun:8000/v1/publicip/ip',
        expect.objectContaining({ headers: { 'X-API-Key': 'secret' } })
      );
      // Docker check is cached briefly
      expect(vi.mocked(execFile).mock.calls.filter((c) => c[1]?.[0] === 'version')).toHaveLength(1);
    });

    it('warns when the service does not answer or refuses the key', async () => {
      vpnReplies('');
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => new Response('Unauthorized', { status: 401 }))
      );
      expect(await createDirect().getStatus()).toMatchObject({
        status: 'warning',
        detail: 'The API key is wrong',
        isDown: false,
        canSwitch: true,
      });
      vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('refused')));
      expect(await createDirect().getStatus()).toMatchObject({
        detail: 'Does not answer',
        isDown: false,
      });
    });
  });

  it('does not include a hardcoded killswitch claim in VPN detail', async () => {
    vpnReplies(CONNECTED);
    const status = await vpn.getStatus();
    expect(status).not.toBeNull();
    expect(status!.detail).not.toMatch(/killswitch/i);
  });

  it('serializes concurrent switchNode calls', async () => {
    vpnReplies(CONNECTED);
    vi.mocked(execFile).mockClear();
    const [a, b] = await Promise.all([vpn.switchNode(), vpn.switchNode()]);
    expect(a).toEqual(b);
    const restarts = vi
      .mocked(execFile)
      .mock.calls.map((c) => c[1])
      .filter((a) => a?.[0] === 'restart');
    expect(restarts).toEqual([
      ['restart', 'test-gluetun-1'],
      ['restart', 'test-qbittorrent-1'],
    ]);
  });

  it('restarts the VPN before the torrent client', async () => {
    vpnReplies(CONNECTED);
    vi.mocked(execFile).mockClear();
    await vpn.switchNode();
    const restarts = vi
      .mocked(execFile)
      .mock.calls.map((c) => c[1])
      .filter((a) => a?.[0] === 'restart');
    expect(restarts).toEqual([
      ['restart', 'test-gluetun-1'],
      ['restart', 'test-qbittorrent-1'],
    ]);
  });

  it('waits for the tunnel to return after switching', async () => {
    vi.useFakeTimers();
    vpnReplies(new Error('starting'), JSON.stringify({ public_ip: '' }), CONNECTED);
    const result = vpn.switchNode();
    await vi.advanceTimersByTimeAsync(4000);
    expect(await result).toEqual({ vpnNode: 'Oslo, Norway' });
  });

  it('reports a failed switch when the tunnel stays down', async () => {
    vi.useFakeTimers();
    vpnReplies(new Error('down'));
    const result = expect(vpn.switchNode()).rejects.toThrow('has not reconnected');
    await vi.advanceTimersByTimeAsync(20_000);
    await result;
  });
});
