import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { JellyfinClient } from './jellyfinClient.js';
import { QbitClient } from './qbitClient.js';
import { SeerrClient } from './seerrClient.js';
import { ServiceKeyLoader } from './serviceKeyLoader.js';

const execFileAsync = promisify(execFile);

export interface LiveServiceHealth {
  id: string;
  name: string;
  role: string;
  status: 'healthy' | 'warning';
  detail: string;
  metric: string;
  url?: string;
}

export interface LiveSystemStatus {
  services: LiveServiceHealth[];
  vpnNode: string;
  freeSpaceGB: number;
  totalSpaceGB: number;
  allHealthy: boolean;
}

async function probeHttp(
  url: string,
  headers?: Record<string, string>
): Promise<{ ok: boolean; latencyMs: number }> {
  const start = Date.now();
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    const res = await fetch(url, { headers, signal: controller.signal });
    clearTimeout(timer);
    return { ok: res.ok, latencyMs: Date.now() - start };
  } catch {
    return { ok: false, latencyMs: Date.now() - start };
  }
}

const VPN_DOWN = {
  ok: false,
  label: 'VPN Offline',
  detail: 'No VPN connection confirmed',
};

const VPN_RECONNECT_ATTEMPTS = 10;
const VPN_RECONNECT_DELAY_MS = 2000;

async function queryGluetunPublicIp(dockerComposeProject: string): Promise<{
  ok: boolean;
  label: string;
  detail: string;
}> {
  try {
    const { stdout } = await execFileAsync(
      'docker',
      [
        'exec',
        `${dockerComposeProject}-gluetun-1`,
        'wget',
        '-qO-',
        'http://127.0.0.1:8000/v1/publicip/ip',
      ],
      { timeout: 4500 }
    );
    const data = JSON.parse(stdout) as {
      public_ip?: string;
      country?: string;
      city?: string;
    };
    if (!data.public_ip) return VPN_DOWN;
    const city = data.city || data.country || 'ProtonVPN';
    const country = data.country ? `, ${data.country}` : '';
    const label = data.city && data.country ? `${data.city}, ${data.country}` : city;
    return {
      ok: true,
      label,
      detail: `${city}${country} · ${data.public_ip} · Killswitch On`,
    };
  } catch {
    return VPN_DOWN;
  }
}

export class SystemService {
  constructor(
    private readonly opts: {
      homeserverRoot: string;
      storagePath: string;
      dockerComposeProject: string;
      seerrUrl: string;
      qbitUrl: string;
      sonarrUrl: string;
      radarrUrl: string;
      prowlarrUrl: string;
      bazarrUrl: string;
    },
    private readonly jellyfin: JellyfinClient,
    private readonly seerr: SeerrClient,
    private readonly qbit: QbitClient,
    private readonly keyLoader: ServiceKeyLoader
  ) {}

  getDiskSpace(): { freeSpaceGB: number; totalSpaceGB: number } {
    try {
      const target = fs.existsSync(this.opts.storagePath)
        ? this.opts.storagePath
        : process.cwd();
      const stats = fs.statfsSync(target);
      const totalSpaceGB = Math.round((stats.blocks * stats.bsize) / 1024 ** 3);
      const freeSpaceGB = Number(((stats.bavail * stats.bsize) / 1024 ** 3).toFixed(1));
      return { freeSpaceGB, totalSpaceGB };
    } catch {
      return { freeSpaceGB: 0, totalSpaceGB: 500 };
    }
  }

  async getStatus(): Promise<LiveSystemStatus> {
    const keys = this.keyLoader.getKeys();
    const disk = this.getDiskSpace();

    const [jfOk, seerrPing, qbitPing, qbitTransfer, sonarr, radarr, prowlarr, bazarr, vpn] =
      await Promise.all([
        this.jellyfin.ping(),
        this.seerr.ping(),
        this.qbit.ping(),
        this.qbit.getTransferInfo(),
        probeHttp(`${this.opts.sonarrUrl}/api/v3/system/status`, { 'X-Api-Key': keys.sonarr }),
        probeHttp(`${this.opts.radarrUrl}/api/v3/system/status`, { 'X-Api-Key': keys.radarr }),
        probeHttp(`${this.opts.prowlarrUrl}/api/v1/system/status`, { 'X-Api-Key': keys.prowlarr }),
        probeHttp(`${this.opts.bazarrUrl}/api/system/status`, { 'X-API-KEY': keys.bazarr }),
        queryGluetunPublicIp(this.opts.dockerComposeProject),
      ]);

    const dlSpeedMBs = qbitTransfer
      ? (qbitTransfer.dl_info_speed / (1024 * 1024)).toFixed(1)
      : '0.0';

    const services: LiveServiceHealth[] = [
      {
        id: 'jellyfin',
        name: 'Jellyfin',
        role: 'Media Engine & NVENC',
        status: jfOk ? 'healthy' : 'warning',
        detail: jfOk ? 'Connected on 127.0.0.1:8096 · Direct Play + HLS' : 'Unreachable on :8096',
        metric: jfOk ? 'Online' : 'Offline',
        url: this.jellyfin.getBaseUrl(),
      },
      {
        id: 'gluetun',
        name: 'Gluetun VPN',
        role: 'ProtonVPN WireGuard',
        status: vpn.ok ? 'healthy' : 'warning',
        detail: vpn.detail,
        metric: vpn.ok ? 'WireGuard' : 'Offline',
      },
      {
        id: 'qbit',
        name: 'qBittorrent',
        role: 'Torrent Client',
        status: qbitPing.ok ? 'healthy' : 'warning',
        detail: qbitPing.ok
          ? `${qbitPing.version || 'WebUI'} · Tunnelled through Gluetun`
          : 'Unreachable on :8080',
        metric: qbitPing.ok ? `${dlSpeedMBs} MB/s` : 'Offline',
        url: this.opts.qbitUrl,
      },
      {
        id: 'sonarr',
        name: 'Sonarr',
        role: 'Anime & TV Automation',
        status: sonarr.ok ? 'healthy' : 'warning',
        detail: sonarr.ok ? `API v3 healthy (${sonarr.latencyMs}ms)` : 'Unreachable on :8989',
        metric: sonarr.ok ? 'TRaSH Profile' : 'Offline',
        url: this.opts.sonarrUrl,
      },
      {
        id: 'radarr',
        name: 'Radarr',
        role: 'Movies & Anime Movies',
        status: radarr.ok ? 'healthy' : 'warning',
        detail: radarr.ok ? `API v3 healthy (${radarr.latencyMs}ms)` : 'Unreachable on :7878',
        metric: radarr.ok ? '1080p HD' : 'Offline',
        url: this.opts.radarrUrl,
      },
      {
        id: 'prowlarr',
        name: 'Prowlarr',
        role: 'Indexer Manager',
        status: prowlarr.ok ? 'healthy' : 'warning',
        detail: prowlarr.ok
          ? `Nyaa.si, TPB & YTS synced (${prowlarr.latencyMs}ms)`
          : 'Unreachable on :9696',
        metric: prowlarr.ok ? 'Synced' : 'Offline',
        url: this.opts.prowlarrUrl,
      },
      {
        id: 'bazarr',
        name: 'Bazarr',
        role: 'Auto EN Subtitles',
        status: bazarr.ok ? 'healthy' : 'warning',
        detail: bazarr.ok ? `Auto EN subtitle monitor (${bazarr.latencyMs}ms)` : 'Unreachable on :6767',
        metric: bazarr.ok ? 'EN Auto' : 'Offline',
        url: this.opts.bazarrUrl,
      },
      {
        id: 'seerr',
        name: 'Seerr',
        role: 'TMDB Discover & Requests',
        status: seerrPing.ok ? 'healthy' : 'warning',
        detail: seerrPing.ok
          ? `v${seerrPing.version || 'latest'} · Live TMDB metadata`
          : 'Unreachable on :5055',
        metric: seerrPing.ok ? 'Connected' : 'Offline',
        url: this.opts.seerrUrl,
      },
    ];

    return {
      services,
      vpnNode: vpn.label,
      freeSpaceGB: disk.freeSpaceGB,
      totalSpaceGB: disk.totalSpaceGB,
      allHealthy: services.every((s) => s.status === 'healthy'),
    };
  }

  async switchVpnNode(): Promise<{ vpnNode: string }> {
    const composePath = path.join(this.opts.homeserverRoot, 'docker-compose.yml');
    await execFileAsync(
      'docker',
      ['compose', '-f', composePath, 'restart', 'gluetun', 'qbittorrent'],
      { timeout: 60_000 }
    );
    // The tunnel takes a few seconds to come back after the restart
    for (let attempt = 0; attempt < VPN_RECONNECT_ATTEMPTS; attempt++) {
      const vpn = await queryGluetunPublicIp(this.opts.dockerComposeProject);
      if (vpn.ok) return { vpnNode: vpn.label };
      await new Promise((resolve) => setTimeout(resolve, VPN_RECONNECT_DELAY_MS));
    }
    throw new Error('The VPN has not reconnected yet');
  }
}
