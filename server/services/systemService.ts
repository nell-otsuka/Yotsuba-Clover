import { readDiskSpace } from '../utils/diskSpace.js';
import { JellyfinClient } from './jellyfinClient.js';
import { QbitClient } from './qbitClient.js';
import { SeerrClient } from './seerrClient.js';
import { ServiceKeyLoader } from './serviceKeyLoader.js';
import { VpnService } from './vpnService.js';

export interface LiveServiceHealth {
  id: string;
  name: string;
  role: string;
  status: 'healthy' | 'warning' | 'unknown';
  detail: string;
  metric: string;
  url?: string;
}

export interface LiveSystemStatus {
  services: LiveServiceHealth[];
  vpnNode: string;
  canSwitchVpn: boolean;
  freeSpaceGB: number;
  totalSpaceGB: number;
  allHealthy: boolean;
  /** False while Seerr numbers seasons differently than Sonarr. */
  seasonsMatch: boolean;
}

interface HttpProbeResult {
  ok: boolean;
  authError?: boolean;
  latencyMs: number;
}

async function probeHttp(
  url: string,
  headers?: Record<string, string>
): Promise<HttpProbeResult> {
  const start = Date.now();
  try {
    const res = await fetch(url, { headers, signal: AbortSignal.timeout(3500) });
    void res.body?.cancel().catch(() => {});
    const authError = res.status === 401 || res.status === 403;
    return { ok: res.ok, authError, latencyMs: Date.now() - start };
  } catch {
    return { ok: false, latencyMs: Date.now() - start };
  }
}

function probeDetail(url: string, probe: HttpProbeResult, okDetail: string): string {
  if (probe.ok) return okDetail;
  if (probe.authError) return 'API key rejected (check configuration)';
  return `Unreachable on ${hostOf(url)}`;
}

function probeMetric(probe: HttpProbeResult, okMetric: string): string {
  if (probe.ok) return okMetric;
  return probe.authError ? 'Auth Error' : 'Offline';
}

const VPN_METRICS = { healthy: 'WireGuard', warning: 'Offline', unknown: 'Not Checked' };

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

function formatBytesPerSec(bytesPerSec: number): string {
  if (!Number.isFinite(bytesPerSec) || bytesPerSec <= 0) return '0 KB/s';
  const mb = bytesPerSec / (1024 * 1024);
  if (mb >= 1) return `${mb.toFixed(1)} MB/s`;
  return `${Math.max(1, Math.round(bytesPerSec / 1024))} KB/s`;
}

export class SystemService {
  constructor(
    private readonly opts: {
      storagePath: string;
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
    private readonly keyLoader: ServiceKeyLoader,
    private readonly vpn: VpnService
  ) {}

  getDiskSpace(): { freeSpaceGB: number; totalSpaceGB: number } {
    const space = readDiskSpace(this.opts.storagePath);
    if (!space) return { freeSpaceGB: 0, totalSpaceGB: 0 };
    return {
      freeSpaceGB: Number((space.freeBytes / 1024 ** 3).toFixed(1)),
      totalSpaceGB: Math.round(space.totalBytes / 1024 ** 3),
    };
  }

  async getStatus(): Promise<LiveSystemStatus> {
    const keys = await this.keyLoader.ensureKeys();
    const disk = this.getDiskSpace();

    const [
      jfOk,
      seerrPing,
      qbitPing,
      qbitTransfer,
      sonarr,
      radarr,
      prowlarr,
      bazarr,
      vpn,
      seasonsMatch,
    ] =
      await Promise.all([
        this.jellyfin.ping(),
        this.seerr.ping(),
        this.qbit.ping(),
        this.qbit.getTransferInfo(),
        probeHttp(`${this.opts.sonarrUrl}/api/v3/system/status`, { 'X-Api-Key': keys.sonarr }),
        probeHttp(`${this.opts.radarrUrl}/api/v3/system/status`, { 'X-Api-Key': keys.radarr }),
        probeHttp(`${this.opts.prowlarrUrl}/api/v1/system/status`, { 'X-Api-Key': keys.prowlarr }),
        probeHttp(`${this.opts.bazarrUrl}/api/system/status`, { 'X-API-KEY': keys.bazarr }),
        this.vpn.getStatus(),
        this.seerr.hasSonarrSeasons().catch(() => false),
      ]);

    const dlSpeedLabel = qbitTransfer ? formatBytesPerSec(qbitTransfer.dl_info_speed) : '0 KB/s';

    const services: LiveServiceHealth[] = [
      {
        id: 'jellyfin',
        name: 'Jellyfin',
        role: 'Media Engine',
        status: jfOk ? 'healthy' : 'warning',
        detail: jfOk
          ? `Connected on ${hostOf(this.jellyfin.getBaseUrl())} · Direct Play + HLS`
          : `Unreachable on ${hostOf(this.jellyfin.getBaseUrl())}`,
        metric: jfOk ? 'Online' : 'Offline',
        url: this.jellyfin.getBaseUrl(),
      },
      {
        id: 'gluetun',
        name: 'Gluetun VPN',
        role: 'ProtonVPN WireGuard',
        status: vpn.status,
        detail: vpn.detail,
        metric: VPN_METRICS[vpn.status],
      },
      {
        id: 'qbit',
        name: 'qBittorrent',
        role: 'Torrent Client',
        status: qbitPing.ok ? 'healthy' : 'warning',
        detail: qbitPing.ok
          ? `${qbitPing.version || 'WebUI'}${vpn.status === 'healthy' ? ' · Tunnelled through Gluetun' : ''}`
          : `Unreachable on ${hostOf(this.opts.qbitUrl)}`,
        metric: qbitPing.ok ? dlSpeedLabel : 'Offline',
        url: this.opts.qbitUrl,
      },
      {
        id: 'sonarr',
        name: 'Sonarr',
        role: 'Anime & TV Automation',
        status: sonarr.ok ? 'healthy' : 'warning',
        detail: probeDetail(this.opts.sonarrUrl, sonarr, `API v3 healthy (${sonarr.latencyMs}ms)`),
        metric: probeMetric(sonarr, 'TRaSH Profile'),
        url: this.opts.sonarrUrl,
      },
      {
        id: 'radarr',
        name: 'Radarr',
        role: 'Movies & Anime Movies',
        status: radarr.ok ? 'healthy' : 'warning',
        detail: probeDetail(this.opts.radarrUrl, radarr, `API v3 healthy (${radarr.latencyMs}ms)`),
        metric: probeMetric(radarr, '1080p HD'),
        url: this.opts.radarrUrl,
      },
      {
        id: 'prowlarr',
        name: 'Prowlarr',
        role: 'Indexer Manager',
        status: prowlarr.ok ? 'healthy' : 'warning',
        detail: probeDetail(
          this.opts.prowlarrUrl,
          prowlarr,
          `Nyaa.si, TPB & YTS synced (${prowlarr.latencyMs}ms)`
        ),
        metric: probeMetric(prowlarr, 'Synced'),
        url: this.opts.prowlarrUrl,
      },
      {
        id: 'bazarr',
        name: 'Bazarr',
        role: 'Auto EN Subtitles',
        status: bazarr.ok ? 'healthy' : 'warning',
        detail: probeDetail(
          this.opts.bazarrUrl,
          bazarr,
          `Auto EN subtitle monitor (${bazarr.latencyMs}ms)`
        ),
        metric: probeMetric(bazarr, 'EN Auto'),
        url: this.opts.bazarrUrl,
      },
      {
        id: 'seerr',
        name: 'Seerr',
        role: 'TMDB Discover & Requests',
        status: seerrPing.ok ? 'healthy' : 'warning',
        detail: seerrPing.ok
          ? `v${seerrPing.version || 'latest'} · Live TMDB metadata`
          : `Unreachable on ${hostOf(this.opts.seerrUrl)}`,
        metric: seerrPing.ok ? 'Connected' : 'Offline',
        url: this.opts.seerrUrl,
      },
    ];

    return {
      services,
      vpnNode: vpn.label,
      canSwitchVpn: vpn.canSwitch,
      freeSpaceGB: disk.freeSpaceGB,
      totalSpaceGB: disk.totalSpaceGB,
      allHealthy: services.every((s) => s.status === 'healthy'),
      seasonsMatch,
    };
  }
}
