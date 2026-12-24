import { readDiskSpace } from '../utils/diskSpace.js';
import { JellyfinClient } from './jellyfinClient.js';
import { QbitClient } from './qbitClient.js';
import { SeerrClient, SeerrError } from './seerrClient.js';
import { ServiceKeyLoader } from './serviceKeyLoader.js';
import { VpnService } from './vpnService.js';

export interface LiveServiceHealth {
  id: string;
  name: string;
  role: string;
  status: 'healthy' | 'warning' | 'unknown';
  detail: string;
  metricLabel: string;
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

const PROBE_TIMEOUT_MS = 3500;
const METRIC_CACHE_TTL_MS = 15_000;

interface HttpProbeResult {
  ok: boolean;
  authError?: boolean;
  latencyMs: number;
}

interface MetricCacheEntry<T> {
  value: T;
  expiresAt: number;
}

interface BazarrProvidersResponse {
  data?: { name?: string; status?: string; retry?: string }[];
}

interface BazarrSettingsResponse {
  general?: { enabled_providers?: string[] };
}

interface ProwlarrIndexerResponse {
  name?: string;
  enable?: boolean;
}

interface JellyfinSessionResponse {
  NowPlayingItem?: unknown;
}

interface JellyfinItemCountsResponse {
  MovieCount?: number;
  SeriesCount?: number;
}

async function probeHttp(
  url: string,
  headers?: Record<string, string>
): Promise<HttpProbeResult> {
  const start = Date.now();
  try {
    const res = await fetch(url, { headers, signal: AbortSignal.timeout(PROBE_TIMEOUT_MS) });
    void res.body?.cancel().catch(() => {});
    const authError = res.status === 401 || res.status === 403;
    return { ok: res.ok, authError, latencyMs: Date.now() - start };
  } catch {
    return { ok: false, latencyMs: Date.now() - start };
  }
}

async function fetchJsonTimed<T>(
  url: string,
  headers?: Record<string, string>
): Promise<T | null> {
  if (!url) return null;
  try {
    const res = await fetch(url, { headers, signal: AbortSignal.timeout(PROBE_TIMEOUT_MS) });
    if (!res.ok) {
      void res.body?.cancel().catch(() => {});
      return null;
    }
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

function probeDetail(url: string, probe: HttpProbeResult, okDetail: string): string {
  if (probe.ok) return okDetail;
  if (probe.authError) return 'API key rejected (check configuration)';
  return `Unreachable on ${hostOf(url)}`;
}

function probeFooter(
  probe: HttpProbeResult,
  okLabel: string,
  okMetric: string
): { metricLabel: string; metric: string } {
  if (probe.ok) return { metricLabel: okLabel, metric: okMetric };
  return { metricLabel: 'Status', metric: probe.authError ? 'Auth Error' : 'Offline' };
}

function formatIndexerNames(names: string[]): string {
  if (names.length <= 3) return names.join(', ');
  return `${names.slice(0, 3).join(', ')} +${names.length - 3} more`;
}

const VPN_METRICS = {
  healthy: { metricLabel: 'Tunnel', metric: 'WireGuard' },
  warning: { metricLabel: 'Status', metric: 'Offline' },
  unknown: { metricLabel: 'Status', metric: 'Not Checked' },
};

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

async function timedCall<T>(fn: () => Promise<T>): Promise<{ value: T; latencyMs: number }> {
  const start = Date.now();
  const value = await fn();
  return { value, latencyMs: Date.now() - start };
}

export class SystemService {
  private readonly metricCache = new Map<string, MetricCacheEntry<unknown>>();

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

  private async getCachedMetric<T>(
    key: string,
    fetcher: () => Promise<T | null>
  ): Promise<T | null> {
    const now = Date.now();
    const cached = this.metricCache.get(key) as MetricCacheEntry<T> | undefined;
    if (cached && now < cached.expiresAt) return cached.value;
    const value = await fetcher();
    if (value !== null) {
      this.metricCache.set(key, { value, expiresAt: now + METRIC_CACHE_TTL_MS });
    }
    return value;
  }

  private jellyfinAuthHeaders(apiKey: string): Record<string, string> {
    const header =
      typeof this.jellyfin.authHeader === 'function'
        ? this.jellyfin.authHeader(apiKey)
        : `MediaBrowser Token="${apiKey}"`;
    return { Authorization: header };
  }

  private async fetchJellyfinMetric(
    baseUrl: string,
    apiKey: string
  ): Promise<{ metricLabel: string; metric: string } | null> {
    if (!baseUrl || !apiKey) return null;
    const headers = this.jellyfinAuthHeaders(apiKey);
    const sessions = await fetchJsonTimed<JellyfinSessionResponse[]>(
      `${baseUrl}/Sessions`,
      headers
    );
    if (Array.isArray(sessions)) {
      const active = sessions.filter((s) => Boolean(s && s.NowPlayingItem)).length;
      return { metricLabel: 'Streams', metric: `${active} active` };
    }
    const totalTitles = await this.getCachedMetric('jellyfin-library', async () => {
      const counts = await fetchJsonTimed<JellyfinItemCountsResponse>(
        `${baseUrl}/Items/Counts`,
        headers
      );
      if (!counts || typeof counts !== 'object') return null;
      if (typeof counts.MovieCount !== 'number' && typeof counts.SeriesCount !== 'number') {
        return null;
      }
      return (counts.MovieCount ?? 0) + (counts.SeriesCount ?? 0);
    });
    if (totalTitles !== null) {
      return {
        metricLabel: 'Library',
        metric: `${totalTitles} ${totalTitles === 1 ? 'title' : 'titles'}`,
      };
    }
    return null;
  }

  private async fetchBazarrProviderSummary(
    baseUrl: string,
    apiKey: string
  ): Promise<{ healthy: number; total: number } | null> {
    if (!baseUrl) return null;
    const headers = { 'X-API-KEY': apiKey };
    const [settings, provRes] = await Promise.all([
      fetchJsonTimed<BazarrSettingsResponse>(`${baseUrl}/api/system/settings`, headers),
      fetchJsonTimed<BazarrProvidersResponse>(`${baseUrl}/api/providers`, headers),
    ]);
    if (!provRes || !Array.isArray(provRes.data)) return null;
    const enabled = settings?.general?.enabled_providers ?? [];
    const byName = new Map(
      provRes.data
        .filter((p): p is { name: string; status?: string; retry?: string } => Boolean(p?.name))
        .map((p) => [p.name, p])
    );
    const names = enabled.length > 0 ? enabled : Array.from(byName.keys());
    const healthy = names.filter((name) => {
      const status = byName.get(name)?.status || 'Good';
      return status.toLowerCase() === 'good';
    }).length;
    return { healthy, total: names.length };
  }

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
    const jfBaseUrl = this.jellyfin.getBaseUrl();
    let seerrAuthError = false;

    const [
      jfPing,
      jfMetric,
      seerrPingTimed,
      qbitPing,
      qbitTransfer,
      qbitActiveCount,
      sonarr,
      sonarrSeriesCount,
      radarr,
      radarrMovieCount,
      prowlarr,
      prowlarrIndexers,
      bazarr,
      bazarrProviders,
      vpn,
      seasonsMatch,
    ] = await Promise.all([
      timedCall(() => this.jellyfin.ping()),
      this.fetchJellyfinMetric(jfBaseUrl, keys.jellyfin),
      timedCall(() => this.seerr.ping()),
      this.qbit.ping(),
      this.qbit.getTransferInfo(),
      this.opts.qbitUrl
        ? fetchJsonTimed<unknown[]>(`${this.opts.qbitUrl}/api/v2/torrents/info?filter=active`).then(
            (list) => (Array.isArray(list) ? list.length : null)
          )
        : Promise.resolve(null),
      probeHttp(`${this.opts.sonarrUrl}/api/v3/system/status`, { 'X-Api-Key': keys.sonarr }),
      this.opts.sonarrUrl
        ? this.getCachedMetric('sonarr-series', async () => {
            const list = await fetchJsonTimed<unknown[]>(`${this.opts.sonarrUrl}/api/v3/series`, {
              'X-Api-Key': keys.sonarr,
            });
            return Array.isArray(list) ? list.length : null;
          })
        : Promise.resolve(null),
      probeHttp(`${this.opts.radarrUrl}/api/v3/system/status`, { 'X-Api-Key': keys.radarr }),
      this.opts.radarrUrl
        ? this.getCachedMetric('radarr-movies', async () => {
            const list = await fetchJsonTimed<unknown[]>(`${this.opts.radarrUrl}/api/v3/movie`, {
              'X-Api-Key': keys.radarr,
            });
            return Array.isArray(list) ? list.length : null;
          })
        : Promise.resolve(null),
      probeHttp(`${this.opts.prowlarrUrl}/api/v1/system/status`, {
        'X-Api-Key': keys.prowlarr,
      }),
      this.opts.prowlarrUrl
        ? this.getCachedMetric('prowlarr-indexers', async () => {
            const list = await fetchJsonTimed<ProwlarrIndexerResponse[]>(
              `${this.opts.prowlarrUrl}/api/v1/indexer`,
              { 'X-Api-Key': keys.prowlarr }
            );
            if (!Array.isArray(list)) return null;
            return list
              .filter((i): i is { name: string; enable: true } => Boolean(i?.enable && i.name?.trim()))
              .map((i) => i.name.trim());
          })
        : Promise.resolve(null),
      probeHttp(`${this.opts.bazarrUrl}/api/system/status`, { 'X-API-KEY': keys.bazarr }),
      this.opts.bazarrUrl
        ? this.getCachedMetric('bazarr-providers', () =>
            this.fetchBazarrProviderSummary(this.opts.bazarrUrl, keys.bazarr)
          )
        : Promise.resolve(null),
      this.vpn.getStatus(),
      this.seerr.hasSonarrSeasons().catch(async (err: unknown) => {
        const status =
          err instanceof SeerrError ? err.status : (err as { status?: unknown } | null)?.status;
        if (status === 401 || status === 403) {
          const initialized = await this.seerr.isInitialized?.();
          if (initialized === false) return true;
          seerrAuthError = true;
        }
        return false;
      }),
    ]);

    const jfOk = jfPing.value;
    const seerrPing = seerrPingTimed.value;
    const seerrProbe: HttpProbeResult = {
      ok: seerrPing.ok && !seerrAuthError,
      authError: seerrPing.ok && seerrAuthError,
      latencyMs: seerrPingTimed.latencyMs,
    };
    const dlSpeedLabel = qbitTransfer ? formatBytesPerSec(qbitTransfer.dl_info_speed) : '0 KB/s';

    const qbitDetailParts = [qbitPing.version || 'WebUI'];
    if (qbitActiveCount !== null) qbitDetailParts.push(`${qbitActiveCount} active`);
    if (vpn.status === 'healthy') qbitDetailParts.push('Tunnelled through Gluetun');

    const sonarrFooter =
      sonarrSeriesCount !== null
        ? probeFooter(sonarr, 'Series', String(sonarrSeriesCount))
        : probeFooter(sonarr, 'Response', `${sonarr.latencyMs}ms`);

    const radarrFooter =
      radarrMovieCount !== null
        ? probeFooter(radarr, 'Movies', String(radarrMovieCount))
        : probeFooter(radarr, 'Response', `${radarr.latencyMs}ms`);

    const prowlarrFooter =
      prowlarrIndexers !== null
        ? probeFooter(prowlarr, 'Indexers', `${prowlarrIndexers.length} active`)
        : probeFooter(prowlarr, 'Response', `${prowlarr.latencyMs}ms`);
    const prowlarrOkDetail =
      prowlarrIndexers === null
        ? `API v1 healthy (${prowlarr.latencyMs}ms)`
        : prowlarrIndexers.length === 0
          ? `No indexers enabled (${prowlarr.latencyMs}ms)`
          : `${formatIndexerNames(prowlarrIndexers)} (${prowlarr.latencyMs}ms)`;

    const bazarrFooter =
      bazarrProviders !== null
        ? probeFooter(bazarr, 'Providers', `${bazarrProviders.healthy} / ${bazarrProviders.total} active`)
        : probeFooter(bazarr, 'Response', `${bazarr.latencyMs}ms`);
    const bazarrOkDetail =
      bazarrProviders === null
        ? `API healthy (${bazarr.latencyMs}ms)`
        : bazarrProviders.total === 0
          ? `No subtitle providers enabled (${bazarr.latencyMs}ms)`
          : bazarrProviders.healthy === bazarrProviders.total
            ? `All ${bazarrProviders.total} providers healthy (${bazarr.latencyMs}ms)`
            : `${bazarrProviders.total - bazarrProviders.healthy} throttled or error (${bazarr.latencyMs}ms)`;

    const jfFooter = jfOk
      ? jfMetric || { metricLabel: 'Response', metric: `${jfPing.latencyMs}ms` }
      : { metricLabel: 'Status', metric: 'Offline' };

    const vpnFooter = VPN_METRICS[vpn.status];

    const services: LiveServiceHealth[] = [
      {
        id: 'jellyfin',
        name: 'Jellyfin',
        role: 'Media Engine',
        status: jfOk ? 'healthy' : 'warning',
        detail: jfOk
          ? `${hostOf(jfBaseUrl)} · Direct Play + HLS (${jfPing.latencyMs}ms)`
          : `Unreachable on ${hostOf(jfBaseUrl)}`,
        ...jfFooter,
        url: jfBaseUrl,
      },
      {
        id: 'gluetun',
        name: 'Gluetun VPN',
        role: 'ProtonVPN WireGuard',
        status: vpn.status,
        detail: vpn.detail,
        ...vpnFooter,
      },
      {
        id: 'qbit',
        name: 'qBittorrent',
        role: 'Torrent Client',
        status: qbitPing.ok ? 'healthy' : 'warning',
        detail: qbitPing.ok
          ? qbitDetailParts.join(' · ')
          : `Unreachable on ${hostOf(this.opts.qbitUrl)}`,
        metricLabel: qbitPing.ok ? 'Transfer' : 'Status',
        metric: qbitPing.ok ? dlSpeedLabel : 'Offline',
        url: this.opts.qbitUrl,
      },
      {
        id: 'sonarr',
        name: 'Sonarr',
        role: 'Anime & TV Automation',
        status: sonarr.ok ? 'healthy' : 'warning',
        detail: probeDetail(this.opts.sonarrUrl, sonarr, `API v3 healthy (${sonarr.latencyMs}ms)`),
        ...sonarrFooter,
        url: this.opts.sonarrUrl,
      },
      {
        id: 'radarr',
        name: 'Radarr',
        role: 'Movies & Anime Movies',
        status: radarr.ok ? 'healthy' : 'warning',
        detail: probeDetail(this.opts.radarrUrl, radarr, `API v3 healthy (${radarr.latencyMs}ms)`),
        ...radarrFooter,
        url: this.opts.radarrUrl,
      },
      {
        id: 'prowlarr',
        name: 'Prowlarr',
        role: 'Indexer Manager',
        status: prowlarr.ok ? 'healthy' : 'warning',
        detail: probeDetail(this.opts.prowlarrUrl, prowlarr, prowlarrOkDetail),
        ...prowlarrFooter,
        url: this.opts.prowlarrUrl,
      },
      {
        id: 'bazarr',
        name: 'Bazarr',
        role: 'Auto EN Subtitles',
        status: bazarr.ok ? 'healthy' : 'warning',
        detail: probeDetail(this.opts.bazarrUrl, bazarr, bazarrOkDetail),
        ...bazarrFooter,
        url: this.opts.bazarrUrl,
      },
      {
        id: 'seerr',
        name: 'Seerr',
        role: 'TMDB Discover & Requests',
        status: seerrProbe.ok ? 'healthy' : 'warning',
        detail: probeDetail(
          this.opts.seerrUrl,
          seerrProbe,
          `v${seerrPing.version || 'latest'} · Live TMDB metadata`
        ),
        ...probeFooter(seerrProbe, 'Response', `${seerrPingTimed.latencyMs}ms`),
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
