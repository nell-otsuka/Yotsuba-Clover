import { afterEach, describe, expect, it, vi } from 'vitest';
import { JellyfinClient } from '../services/jellyfinClient.js';
import { QbitClient } from '../services/qbitClient.js';
import { SeerrClient } from '../services/seerrClient.js';
import { ServiceKeyLoader } from '../services/serviceKeyLoader.js';
import { SystemService } from '../services/systemService.js';
import { VpnService } from '../services/vpnService.js';

describe('SystemService', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('surfaces 401/403 API key errors and does not mask seasonsMatch failures as true', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.includes('sonarr')) return new Response('Unauthorized', { status: 401 });
        if (url.includes('radarr')) return new Response('Forbidden', { status: 403 });
        return new Response('{}', { status: 200 });
      })
    );

    const service = new SystemService(
      {
        storagePath: '.',
        seerrUrl: 'http://seerr',
        qbitUrl: 'http://qbit',
        sonarrUrl: 'http://sonarr',
        radarrUrl: 'http://radarr',
        prowlarrUrl: 'http://prowlarr',
        bazarrUrl: 'http://bazarr',
      },
      { ping: async () => true, getBaseUrl: () => 'http://jf' } as unknown as JellyfinClient,
      {
        ping: async () => ({ ok: true }),
        hasSonarrSeasons: async () => {
          throw new Error('Seerr unreachable');
        },
      } as unknown as SeerrClient,
      { ping: async () => ({ ok: true }), getTransferInfo: async () => null } as unknown as QbitClient,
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
    expect(status.seasonsMatch).toBe(false);
    expect(status.allHealthy).toBe(false);
    expect(status.services.find((s) => s.id === 'sonarr')).toMatchObject({
      status: 'warning',
      metric: 'Auth Error',
    });
    expect(status.services.find((s) => s.id === 'radarr')).toMatchObject({
      status: 'warning',
      metric: 'Auth Error',
    });
  });

  it('returns zero disk space instead of falling back to cwd when storagePath does not exist', () => {
    const service = new SystemService(
      {
        storagePath: './definitely-missing-storage-path-xyz',
        seerrUrl: '',
        qbitUrl: '',
        sonarrUrl: '',
        radarrUrl: '',
        prowlarrUrl: '',
        bazarrUrl: '',
      },
      {} as JellyfinClient,
      {} as SeerrClient,
      {} as QbitClient,
      {} as ServiceKeyLoader,
      {} as VpnService
    );

    expect(service.getDiskSpace()).toEqual({ freeSpaceGB: 0, totalSpaceGB: 0 });
  });
});
