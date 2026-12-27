import { readDiskSpace } from '../utils/diskSpace.js';
import net from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { JellyfinClient } from '../services/jellyfinClient.js';
import { QbitClient } from '../services/qbitClient.js';
import { SeerrClient, SeerrError } from '../services/seerrClient.js';
import { ServiceKeyLoader } from '../services/serviceKeyLoader.js';
import { SystemService } from '../services/systemService.js';
import { VpnService } from '../services/vpnService.js';

const DEFAULT_OPTS = {
  readSpace: () => readDiskSpace('.'),
  services: {
    seerrUrl: 'http://seerr',
    qbitUrl: 'http://qbit',
    sonarrUrl: 'http://sonarr',
    radarrUrl: 'http://radarr',
    prowlarrUrl: 'http://prowlarr',
    bazarrUrl: 'http://bazarr',
    syncplayServer: '',
  },
};

const DEFAULT_KEYS = {
  seerr: 'seerr-key',
  jellyfin: 'jf-key',
  sonarr: 'sonarr-key',
  radarr: 'radarr-key',
  prowlarr: 'prowlarr-key',
  bazarr: 'bazarr-key',
};

function makeService(overrides?: {
  services?: Partial<typeof DEFAULT_OPTS.services>;
  jfOk?: boolean;
  seerrOk?: boolean;
  seerrVersion?: string;
  qbitOk?: boolean;
  qbitVersion?: string;
  dlSpeed?: number;
  keys?: Partial<typeof DEFAULT_KEYS>;
  vpn?: { status: 'healthy' | 'warning' | 'unknown'; label: string; detail: string; metric: string; isDown: boolean; canSwitch: boolean } | null;
  seasonsMatch?: boolean;
}) {
  const jfOk = overrides?.jfOk ?? true;
  const seerrOk = overrides?.seerrOk ?? true;
  const qbitOk = overrides?.qbitOk ?? true;
  return new SystemService(
    { ...DEFAULT_OPTS, services: { ...DEFAULT_OPTS.services, ...overrides?.services } },
    {
      ping: async () => jfOk,
      getBaseUrl: () => 'http://jf:8096',
      authHeader: (token?: string) => `MediaBrowser Token="${token}"`,
    } as unknown as JellyfinClient,
    {
      ping: async () => ({ ok: seerrOk, version: overrides?.seerrVersion ?? '2.1.0' }),
      hasSonarrSeasons: async () => overrides?.seasonsMatch ?? true,
    } as unknown as SeerrClient,
    {
      ping: async () => ({ ok: qbitOk, version: overrides?.qbitVersion ?? 'v5.0.3' }),
      getTorrents: async () => {
        if (overrides?.dlSpeed === undefined) throw new Error('offline');
        return [{}, {}];
      },
      getTransferInfo: async () =>
        overrides?.dlSpeed !== undefined
          ? { dl_info_speed: overrides.dlSpeed, up_info_speed: 0, connection_status: 'connected' }
          : null,
    } as unknown as QbitClient,
    {
      ensureKeys: async () => ({ ...DEFAULT_KEYS, ...overrides?.keys }),
    } as unknown as ServiceKeyLoader,
    {
      getStatus: async () =>
        overrides?.vpn !== undefined ? overrides.vpn : {
          status: 'healthy',
          label: 'Tokyo, Japan',
          detail: 'Tokyo, Japan (198.51.100.10)',
          metric: 'Connected',
          isDown: false,
          canSwitch: false,
        },
    } as unknown as VpnService
  );
}

describe('SystemService', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('surfaces 401/403 API key errors and only reports seasons that Seerr says are different', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.includes('sonarr')) return new Response('Unauthorized', { status: 401 });
        if (url.includes('radarr')) return new Response('Forbidden', { status: 403 });
        return new Response('{}', { status: 200 });
      })
    );

    const service = new SystemService(
      DEFAULT_OPTS,
      { ping: async () => true, getBaseUrl: () => 'http://jf' } as unknown as JellyfinClient,
      {
        ping: async () => ({ ok: true }),
        hasSonarrSeasons: async () => {
          throw new Error('Seerr unreachable');
        },
      } as unknown as SeerrClient,
      { ping: async () => ({ ok: true }), getTorrents: async () => [{}, {}], getTransferInfo: async () => null } as unknown as QbitClient,
      {
        ensureKeys: async () => ({
          seerr: '',
          jellyfin: '',
          sonarr: 'bad',
          radarr: 'bad',
          prowlarr: 'ok',
          bazarr: 'ok',
        }),
      } as unknown as ServiceKeyLoader,
      {
        getStatus: async () => ({ status: 'healthy', label: 'JP', detail: 'JP', canSwitch: false }),
      } as unknown as VpnService
    );

    const status = await service.getStatus();
    expect(status.seasonsMatch).toBe(true);
    expect(status.services.find((s) => s.id === 'sonarr')).toMatchObject({
      status: 'warning',
      metricLabel: 'Status',
      metric: 'Auth Error',
    });
    expect(status.services.find((s) => s.id === 'radarr')).toMatchObject({
      status: 'warning',
      metricLabel: 'Status',
      metric: 'Auth Error',
    });
  });

  it('warns when nothing can be searched, although the service itself answers', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.endsWith('/api/v1/indexer')) return Response.json([{ name: 'Off', enable: false }]);
        if (url.endsWith('/api/providers')) {
          return Response.json({ data: [{ name: 'one', status: 'Throttled' }] });
        }
        return Response.json({});
      })
    );
    const { services } = await makeService().getStatus();
    const stateOf = (id: string) => services.find((s) => s.id === id)?.status;
    expect(stateOf('prowlarr')).toBe('warning');
    expect(stateOf('bazarr')).toBe('warning');
    expect(stateOf('sonarr')).toBe('healthy');
  });

  it('populates real live metrics and metric labels for every healthy service', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url === 'http://jf:8096/Sessions') {
          return Response.json([
            { Id: '1', NowPlayingItem: { Name: 'Movie A' } },
            { Id: '2' },
            { Id: '3', NowPlayingItem: { Name: 'Show B' } },
          ]);
        }
        if (url === 'http://sonarr/api/v3/system/status') return Response.json({ version: '4.0' });
        if (url === 'http://sonarr/api/v3/series') return Response.json([{}, {}, {}]);
        if (url === 'http://radarr/api/v3/system/status') return Response.json({ version: '5.0' });
        if (url === 'http://radarr/api/v3/movie') return Response.json([{}, {}]);
        if (url === 'http://prowlarr/api/v1/system/status') return Response.json({ version: '1.0' });
        if (url === 'http://prowlarr/api/v1/indexer') {
          return Response.json([
            { id: 1, name: 'Nyaa.si', enable: true },
            { id: 2, name: 'DisabledSite', enable: false },
            { id: 3, name: '1337x', enable: true },
          ]);
        }
        if (url === 'http://bazarr/api/system/status') return Response.json({ data: {} });
        if (url === 'http://bazarr/api/system/settings') {
          return Response.json({ general: { enabled_providers: ['opensubtitlescom', 'animetosho', 'podnapisi'] } });
        }
        if (url === 'http://bazarr/api/providers') {
          return Response.json({
            data: [
              { name: 'opensubtitlescom', status: 'Good' },
              { name: 'animetosho', status: 'Throttled' },
              { name: 'ignored', status: 'Error' },
            ],
          });
        }
        return new Response('Not found', { status: 404 });
      })
    );

    const status = await makeService({ dlSpeed: 2.5 * 1024 * 1024 }).getStatus();

    const byId = Object.fromEntries(status.services.map((s) => [s.id, s]));

    expect(byId.jellyfin).toMatchObject({
      status: 'healthy',
      metricLabel: 'Streams',
      metric: '2 active',
    });
    expect(byId.jellyfin.detail).toMatch(/jf:8096.*\d+ms/);

    expect(byId.gluetun).toMatchObject({
      status: 'healthy',
      metricLabel: 'Status',
      metric: 'Connected',
      detail: 'Tokyo, Japan (198.51.100.10)',
    });

    expect(byId.qbit).toMatchObject({
      status: 'healthy',
      metricLabel: 'Transfer',
      metric: '2.5 MB/s',
      detail: 'v5.0.3, 2 active',
    });

    expect(byId.sonarr).toMatchObject({
      status: 'healthy',
      metricLabel: 'Series',
      metric: '3',
    });

    expect(byId.radarr).toMatchObject({
      status: 'healthy',
      metricLabel: 'Movies',
      metric: '2',
    });

    expect(byId.prowlarr).toMatchObject({
      status: 'healthy',
      metricLabel: 'Indexers',
      metric: '2 active',
    });
    expect(byId.prowlarr.detail).toContain('Nyaa.si, 1337x');
    expect(byId.prowlarr.detail).not.toContain('DisabledSite');
    expect(byId.prowlarr.detail).not.toContain('YTS');

    expect(byId.bazarr).toMatchObject({
      status: 'healthy',
      metricLabel: 'Providers',
      metric: '2 / 3 active',
    });
    expect(byId.bazarr.detail).toContain('1 throttled or error');

    expect(byId.seerr).toMatchObject({
      status: 'healthy',
      metricLabel: 'Response',
    });
    expect(byId.seerr.metric).toMatch(/^\d+ms$/);
  });

  it('only lists what this host uses', async () => {
    const off = { seerrUrl: '', qbitUrl: '', sonarrUrl: '', radarrUrl: '', prowlarrUrl: '', bazarrUrl: '' };
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 200 })));
    const status = await makeService({ services: off, vpn: null, seasonsMatch: false }).getStatus();
    expect(status.services.map((s) => s.id)).toEqual(['jellyfin']);
    expect(status).toMatchObject({ seasonsMatch: true, vpnNode: null });
  });

  it('asks the Syncplay server for an answer', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 200 })));
    const server = net.createServer((socket) => socket.once('data', () => socket.write('{}\r\n')));
    const silent = net.createServer();
    const listen = (s: net.Server) =>
      new Promise<string>((resolve) =>
        s.listen(0, '127.0.0.1', () => resolve(`127.0.0.1:${(s.address() as net.AddressInfo).port}`))
      );
    const card = async (syncplayServer: string) =>
      (await makeService({ services: { syncplayServer } }).getStatus()).services.find(
        (s) => s.id === 'syncplay'
      );
    const address = await listen(server);
    expect(await card(address)).toMatchObject({ status: 'healthy', detail: address });
    expect(await card(await listen(silent))).toMatchObject({ status: 'warning', metric: 'Offline' });
    server.close();
    silent.close();
  });

  it('falls back to Jellyfin library count when Sessions is unavailable', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url === 'http://jf:8096/Sessions') return new Response('Forbidden', { status: 403 });
        if (url === 'http://jf:8096/Items/Counts') {
          return Response.json({ MovieCount: 12, SeriesCount: 5 });
        }
        return new Response('{}', { status: 200 });
      })
    );

    const status = await makeService().getStatus();
    expect(status.services.find((s) => s.id === 'jellyfin')).toMatchObject({
      status: 'healthy',
      metricLabel: 'Library',
      metric: '17 titles',
    });
  });

  it('falls back cleanly to live latency instead of static badges when metric endpoints fail', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.includes('/system/status')) return Response.json({ ok: true });
        return new Response('Server Error', { status: 500 });
      })
    );

    const status = await makeService().getStatus();
    const byId = Object.fromEntries(status.services.map((s) => [s.id, s]));

    for (const id of ['jellyfin', 'sonarr', 'radarr', 'prowlarr', 'bazarr', 'seerr']) {
      expect(byId[id].status).toBe('healthy');
      expect(byId[id].metricLabel).toBe('Response');
      expect(byId[id].metric).toMatch(/^\d+ms$/);
    }

    expect(byId.prowlarr.detail).not.toMatch(/Nyaa\.si|TPB|YTS/);
    expect(byId.qbit.detail).not.toContain('active');
    expect(byId.qbit).toMatchObject({ metricLabel: 'Transfer', metric: '0 KB/s' });
  });

  it('summarizes more than three Prowlarr indexers concisely and handles zero enabled indexers', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.includes('/system/status')) return Response.json({ ok: true });
        if (url === 'http://prowlarr/api/v1/indexer') {
          return Response.json([
            { name: 'Nyaa.si', enable: true },
            { name: '1337x', enable: true },
            { name: 'TPB', enable: true },
            { name: 'YTS', enable: true },
          ]);
        }
        return new Response('{}', { status: 200 });
      })
    );

    const many = await makeService().getStatus();
    const prowlarrMany = many.services.find((s) => s.id === 'prowlarr')!;
    expect(prowlarrMany).toMatchObject({ metricLabel: 'Indexers', metric: '4 active' });
    expect(prowlarrMany.detail).toContain('Nyaa.si, 1337x, TPB and 1 more');

    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.includes('/system/status')) return Response.json({ ok: true });
        if (url === 'http://prowlarr/api/v1/indexer') {
          return Response.json([{ name: 'Disabled', enable: false }]);
        }
        return new Response('{}', { status: 200 });
      })
    );

    const empty = await makeService().getStatus();
    const prowlarrEmpty = empty.services.find((s) => s.id === 'prowlarr')!;
    expect(prowlarrEmpty).toMatchObject({ metricLabel: 'Indexers', metric: '0 active' });
    expect(prowlarrEmpty.detail).toContain('No indexers enabled');
  });

  it('reports Status: Offline for unhealthy services and Status: Not Checked for unknown VPN', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new Error('ECONNREFUSED');
      })
    );

    const status = await makeService({
      jfOk: false,
      seerrOk: false,
      qbitOk: false,
      vpn: { status: 'unknown', label: 'VPN Not Checked', detail: 'VPN status is not available', metric: 'Not Checked', isDown: false, canSwitch: false },
    }).getStatus();

    const byId = Object.fromEntries(status.services.map((s) => [s.id, s]));

    for (const id of ['jellyfin', 'qbit', 'sonarr', 'radarr', 'prowlarr', 'bazarr', 'seerr']) {
      expect(byId[id]).toMatchObject({
        status: 'warning',
        metricLabel: 'Status',
        metric: 'Offline',
      });
    }
    expect(byId.gluetun).toMatchObject({
      status: 'unknown',
      metricLabel: 'Status',
      metric: 'Not Checked',
    });
  });

  it('caches secondary count metrics briefly across repeated status refreshes', async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes('/system/status')) return Response.json({ ok: true });
      if (url === 'http://sonarr/api/v3/series') return Response.json([{}, {}]);
      if (url === 'http://radarr/api/v3/movie') return Response.json([{}]);
      if (url === 'http://prowlarr/api/v1/indexer') {
        return Response.json([{ name: 'Nyaa.si', enable: true }]);
      }
      if (url === 'http://bazarr/api/providers') {
        return Response.json({ data: [{ name: 'animetosho', status: 'Good' }] });
      }
      return new Response('{}', { status: 200 });
    });
    vi.stubGlobal('fetch', fetchMock);

    const service = makeService();
    await service.getStatus();
    await service.getStatus();

    const seriesCalls = fetchMock.mock.calls.filter(([u]) => u === 'http://sonarr/api/v3/series');
    const movieCalls = fetchMock.mock.calls.filter(([u]) => u === 'http://radarr/api/v3/movie');
    const indexerCalls = fetchMock.mock.calls.filter(([u]) => u === 'http://prowlarr/api/v1/indexer');
    const bazarrCalls = fetchMock.mock.calls.filter(([u]) => u === 'http://bazarr/api/providers');

    expect(seriesCalls).toHaveLength(1);
    expect(movieCalls).toHaveLength(1);
    expect(indexerCalls).toHaveLength(1);
    expect(bazarrCalls).toHaveLength(1);
  });

  it('returns zero disk space instead of falling back to cwd when storagePath does not exist', () => {
    const service = new SystemService(
      {
        readSpace: () => readDiskSpace('./definitely-missing-storage-path-xyz'),
        services: {
          seerrUrl: '',
          qbitUrl: '',
          sonarrUrl: '',
          radarrUrl: '',
          prowlarrUrl: '',
          bazarrUrl: '',
        },
      },
      {} as JellyfinClient,
      {} as SeerrClient,
      {} as QbitClient,
      {} as ServiceKeyLoader,
      {} as VpnService
    );

    expect(service.getDiskSpace()).toEqual({ freeSpaceGB: 0, totalSpaceGB: 0 });
  });

  it('reports Seerr warning / Auth Error when hasSonarrSeasons rejects with 401 or 403', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 200 })));

    for (const authStatus of [401, 403]) {
      const service = new SystemService(
        DEFAULT_OPTS,
        { ping: async () => true, getBaseUrl: () => 'http://jf' } as unknown as JellyfinClient,
        {
          ping: async () => ({ ok: true, version: '2.1.0' }),
          hasSonarrSeasons: async () => {
            throw new SeerrError(`Seerr error (${authStatus})`, authStatus);
          },
        } as unknown as SeerrClient,
        { ping: async () => ({ ok: true }), getTorrents: async () => [{}, {}], getTransferInfo: async () => null } as unknown as QbitClient,
        { ensureKeys: async () => DEFAULT_KEYS } as unknown as ServiceKeyLoader,
        {
          getStatus: async () => ({ status: 'healthy', label: 'JP', detail: 'JP', canSwitch: false }),
        } as unknown as VpnService
      );

      const status = await service.getStatus();
      expect(status.services.find((s) => s.id === 'seerr')).toMatchObject({
        status: 'warning',
        detail: 'API key rejected (check configuration)',
        metricLabel: 'Status',
        metric: 'Auth Error',
      });
    }
  });

  it('keeps Seerr healthy when uninitialized Seerr rejects hasSonarrSeasons with 403', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 200 })));

    const service = new SystemService(
      DEFAULT_OPTS,
      { ping: async () => true, getBaseUrl: () => 'http://jf' } as unknown as JellyfinClient,
      {
        ping: async () => ({ ok: true, version: '3.5.2' }),
        isInitialized: async () => false,
        hasSonarrSeasons: async () => {
          throw new SeerrError('Seerr error (403)', 403);
        },
      } as unknown as SeerrClient,
      { ping: async () => ({ ok: true }), getTorrents: async () => [{}, {}], getTransferInfo: async () => null } as unknown as QbitClient,
      { ensureKeys: async () => DEFAULT_KEYS } as unknown as ServiceKeyLoader,
      {
        getStatus: async () => ({ status: 'healthy', label: 'JP', detail: 'JP', canSwitch: false }),
      } as unknown as VpnService
    );

    const status = await service.getStatus();
    expect(status.seasonsMatch).toBe(true);
    expect(status.services.find((s) => s.id === 'seerr')).toMatchObject({
      status: 'healthy',
      metricLabel: 'Response',
    });
  });
});
