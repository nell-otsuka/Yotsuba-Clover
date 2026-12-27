import { DiskSpace } from '../utils/diskSpace.js';
import { JellyfinClient } from './jellyfinClient.js';
import { QbitClient } from './qbitClient.js';
import { SeerrClient, SeerrError } from './seerrClient.js';
import { ServiceKeyLoader } from './serviceKeyLoader.js';
import { probeSyncplay } from './syncplay/probe.js';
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
  /** Null when this host has no VPN. */
  vpnNode: string | null;
  canSwitchVpn: boolean;
  /** Sure that there is no connection, not only that nobody could tell. */
  isVpnDown: boolean;
  freeSpaceGB: number;
  totalSpaceGB: number;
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

/** Services that are off are not asked. */
function whenOn<T>(address: string, ask: () => Promise<T>): Promise<T | null> {
  return address ? ask() : Promise.resolve(null);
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
  return `${names.slice(0, 3).join(', ')} and ${names.length - 3} more`;
}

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
      readSpace: () => DiskSpace | null;
      /** The part of the settings with the address of each service, blank when it is off. */
      services: {
        seerrUrl: string;
        qbitUrl: string;
        sonarrUrl: string;
        radarrUrl: string;
        prowlarrUrl: string;
        bazarrUrl: string;
        syncplayServer: string;
      };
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
    const space = this.opts.readSpace();
    if (!space) return { freeSpaceGB: 0, totalSpaceGB: 0 };
    return {
      freeSpaceGB: Number((space.freeBytes / 1024 ** 3).toFixed(1)),
      totalSpaceGB: Math.round(space.totalBytes / 1024 ** 3),
    };
  }

  async getStatus(): Promise<LiveSystemStatus> {
    const keys = await this.keyLoader.ensureKeys();
    const disk = this.getDiskSpace();
    const [jellyfin, vpn, qbit, sonarr, radarr, prowlarr, bazarr, seerr, syncplay] =
      await Promise.all([
        this.checkJellyfin(keys.jellyfin),
        this.vpn.getStatus(),
        whenOn(this.opts.services.qbitUrl, () => this.checkQbit()),
        whenOn(this.opts.services.sonarrUrl, () => this.checkSonarr(keys.sonarr)),
        whenOn(this.opts.services.radarrUrl, () => this.checkRadarr(keys.radarr)),
        whenOn(this.opts.services.prowlarrUrl, () => this.checkProwlarr(keys.prowlarr)),
        whenOn(this.opts.services.bazarrUrl, () => this.checkBazarr(keys.bazarr)),
        whenOn(this.opts.services.seerrUrl, () => this.checkSeerr()),
        whenOn(this.opts.services.syncplayServer, () => this.checkSyncplay()),
      ]);

    const gluetun: LiveServiceHealth | null = vpn && {
      id: 'gluetun',
      name: 'Gluetun',
      role: 'VPN',
      status: vpn.status,
      detail: vpn.detail,
      metricLabel: 'Status',
      metric: vpn.metric,
    };
    const services = [
      jellyfin,
      gluetun,
      qbit,
      sonarr,
      radarr,
      prowlarr,
      bazarr,
      seerr?.card ?? null,
      syncplay,
    ].filter((service) => service !== null);

    return {
      services,
      vpnNode: vpn?.label ?? null,
      canSwitchVpn: vpn?.canSwitch ?? false,
      isVpnDown: vpn?.isDown ?? false,
      freeSpaceGB: disk.freeSpaceGB,
      totalSpaceGB: disk.totalSpaceGB,
      seasonsMatch: !sonarr || (seerr?.seasonsMatch ?? true),
    };
  }

  private async checkJellyfin(apiKey: string): Promise<LiveServiceHealth> {
    const url = this.jellyfin.getBaseUrl();
    const [{ value: ok, latencyMs }, metric] = await Promise.all([
      timedCall(() => this.jellyfin.ping()),
      this.fetchJellyfinMetric(url, apiKey),
    ]);
    return {
      id: 'jellyfin',
      name: 'Jellyfin',
      role: 'Media Engine',
      status: ok ? 'healthy' : 'warning',
      detail: ok
        ? `${hostOf(url)} (${latencyMs}ms)`
        : `Unreachable on ${hostOf(url)}`,
      ...(ok
        ? metric || { metricLabel: 'Response', metric: `${latencyMs}ms` }
        : { metricLabel: 'Status', metric: 'Offline' }),
      url,
    };
  }

  private async checkQbit(): Promise<LiveServiceHealth> {
    const url = this.opts.services.qbitUrl;
    const [ping, transfer, active] = await Promise.all([
      this.qbit.ping(),
      this.qbit.getTransferInfo(),
      this.qbit.getTorrents('active').catch(() => null),
    ]);
    const details = [ping.version || 'WebUI'];
    if (active) details.push(`${active.length} active`);
    return {
      id: 'qbit',
      name: 'qBittorrent',
      role: 'Torrent Client',
      status: ping.ok ? 'healthy' : 'warning',
      detail: ping.ok ? details.join(', ') : ping.error || `Unreachable on ${hostOf(url)}`,
      metricLabel: ping.ok ? 'Transfer' : 'Status',
      metric: ping.ok ? formatBytesPerSec(transfer?.dl_info_speed ?? 0) : 'Offline',
      url,
    };
  }

  private async checkSonarr(apiKey: string): Promise<LiveServiceHealth> {
    const { probe, count } = await this.checkArr(this.opts.services.sonarrUrl, 'series', apiKey);
    return {
      id: 'sonarr',
      name: 'Sonarr',
      role: 'Series Automation',
      status: probe.ok ? 'healthy' : 'warning',
      detail: probeDetail(this.opts.services.sonarrUrl, probe, `API v3 healthy (${probe.latencyMs}ms)`),
      ...(count !== null
        ? probeFooter(probe, 'Series', String(count))
        : probeFooter(probe, 'Response', `${probe.latencyMs}ms`)),
      url: this.opts.services.sonarrUrl,
    };
  }

  private async checkRadarr(apiKey: string): Promise<LiveServiceHealth> {
    const { probe, count } = await this.checkArr(this.opts.services.radarrUrl, 'movie', apiKey);
    return {
      id: 'radarr',
      name: 'Radarr',
      role: 'Movie Automation',
      status: probe.ok ? 'healthy' : 'warning',
      detail: probeDetail(this.opts.services.radarrUrl, probe, `API v3 healthy (${probe.latencyMs}ms)`),
      ...(count !== null
        ? probeFooter(probe, 'Movies', String(count))
        : probeFooter(probe, 'Response', `${probe.latencyMs}ms`)),
      url: this.opts.services.radarrUrl,
    };
  }

  private async checkArr(
    url: string,
    list: 'series' | 'movie',
    apiKey: string
  ): Promise<{ probe: HttpProbeResult; count: number | null }> {
    const headers = { 'X-Api-Key': apiKey };
    const [probe, count] = await Promise.all([
      probeHttp(`${url}/api/v3/system/status`, headers),
      this.getCachedMetric(`arr-${list}`, async () => {
        const titles = await fetchJsonTimed<unknown[]>(`${url}/api/v3/${list}`, headers);
        return Array.isArray(titles) ? titles.length : null;
      }),
    ]);
    return { probe, count };
  }

  private async checkProwlarr(apiKey: string): Promise<LiveServiceHealth> {
    const url = this.opts.services.prowlarrUrl;
    const headers = { 'X-Api-Key': apiKey };
    const [probe, indexers] = await Promise.all([
      probeHttp(`${url}/api/v1/system/status`, headers),
      this.getCachedMetric('prowlarr-indexers', async () => {
        const list = await fetchJsonTimed<ProwlarrIndexerResponse[]>(
          `${url}/api/v1/indexer`,
          headers
        );
        if (!Array.isArray(list)) return null;
        return list
          .filter((i): i is { name: string; enable: true } => Boolean(i?.enable && i.name?.trim()))
          .map((i) => i.name.trim());
      }),
    ]);
    const okDetail =
      indexers === null
        ? 'API v1 healthy'
        : indexers.length === 0
          ? 'No indexers enabled'
          : formatIndexerNames(indexers);
    return {
      id: 'prowlarr',
      name: 'Prowlarr',
      role: 'Indexer Manager',
      // Without an indexer, every search stays empty
      status: probe.ok && indexers?.length !== 0 ? 'healthy' : 'warning',
      detail: probeDetail(url, probe, `${okDetail} (${probe.latencyMs}ms)`),
      ...(indexers !== null
        ? probeFooter(probe, 'Indexers', `${indexers.length} active`)
        : probeFooter(probe, 'Response', `${probe.latencyMs}ms`)),
      url,
    };
  }

  private async checkBazarr(apiKey: string): Promise<LiveServiceHealth> {
    const url = this.opts.services.bazarrUrl;
    const [probe, providers] = await Promise.all([
      probeHttp(`${url}/api/system/status`, { 'X-API-KEY': apiKey }),
      this.getCachedMetric('bazarr-providers', () => this.fetchBazarrProviderSummary(url, apiKey)),
    ]);
    const okDetail =
      providers === null
        ? 'API healthy'
        : providers.total === 0
          ? 'No subtitle providers enabled'
          : providers.healthy === providers.total
            ? `All ${providers.total} providers healthy`
            : `${providers.total - providers.healthy} throttled or error`;
    return {
      id: 'bazarr',
      name: 'Bazarr',
      role: 'Subtitles',
      // One that rests for a while is normal, but without any, no subtitles are found
      status: probe.ok && providers?.healthy !== 0 ? 'healthy' : 'warning',
      detail: probeDetail(url, probe, `${okDetail} (${probe.latencyMs}ms)`),
      ...(providers !== null
        ? probeFooter(probe, 'Providers', `${providers.healthy} / ${providers.total} active`)
        : probeFooter(probe, 'Response', `${probe.latencyMs}ms`)),
      url,
    };
  }

  private async checkSeerr(): Promise<{ card: LiveServiceHealth; seasonsMatch: boolean }> {
    const url = this.opts.services.seerrUrl;
    let keyRejected = false;
    const [{ value: ping, latencyMs }, seasonsMatch] = await Promise.all([
      timedCall(() => this.seerr.ping()),
      // Only an answer from Seerr can say that the seasons differ
      this.seerr.hasSonarrSeasons().catch(async (err: unknown) => {
        const status =
          err instanceof SeerrError ? err.status : (err as { status?: unknown } | null)?.status;
        if (status === 401 || status === 403) {
          keyRejected = (await this.seerr.isInitialized?.()) !== false;
        }
        return true;
      }),
    ]);
    const probe: HttpProbeResult = {
      ok: ping.ok && !keyRejected,
      authError: ping.ok && keyRejected,
      latencyMs,
    };
    return {
      seasonsMatch,
      card: {
        id: 'seerr',
        name: 'Seerr',
        role: 'Discover & Requests',
        status: probe.ok ? 'healthy' : 'warning',
        detail: probeDetail(url, probe, `v${ping.version || 'latest'} with live TMDB metadata`),
        ...probeFooter(probe, 'Response', `${latencyMs}ms`),
        url,
      },
    };
  }

  private async checkSyncplay(): Promise<LiveServiceHealth> {
    const address = this.opts.services.syncplayServer;
    const answer = await this.getCachedMetric(`syncplay ${address}`, async () => {
      const probe = await probeSyncplay(address);
      return probe.ok ? probe : null;
    });
    return {
      id: 'syncplay',
      name: 'Syncplay',
      role: 'Watch Together',
      status: answer ? 'healthy' : 'warning',
      detail: answer ? address : `Unreachable on ${address}`,
      metricLabel: answer ? 'Response' : 'Status',
      metric: answer ? `${answer.latencyMs}ms` : 'Offline',
    };
  }
}
