import { toGB } from '../utils/bytes.js';
import type { DiskSpace } from '../utils/diskSpace.js';
import type { JellyfinClient } from './jellyfinClient.js';
import type { QbitClient } from './qbitClient.js';
import { SeerrClient, SeerrError } from './seerrClient.js';
import type { ServiceKeyLoader } from './serviceKeyLoader.js';
import { probeSyncplay } from './syncplay/probe.js';
import {
  CONNECTED,
  countOf,
  fetchBazarrProviderSummary,
  fetchJsonTimed,
  formatBazarrDetail,
  formatBytesPerSec,
  formatProwlarrDetail,
  HttpProbeResult,
  JellyfinItemCountsResponse,
  JellyfinSessionResponse,
  LiveServiceHealth,
  NO_ANSWER,
  probeDetail,
  probeHttp,
  ProwlarrIndexerResponse,
  whenOn,
} from './systemChecks.js';
import type { VpnService } from './vpnService.js';

export type { LiveServiceHealth };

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

const METRIC_CACHE_TTL_MS = 15_000;

interface MetricCacheEntry<T> {
  value: T;
  expiresAt: number;
}

export class SystemService {
  private metricCache = new Map<string, MetricCacheEntry<unknown>>();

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

  /** After a service was added, changed or removed. */
  forget(): void {
    this.metricCache = new Map();
  }

  private async getCachedMetric<T>(
    key: string,
    fetcher: () => Promise<T | null>
  ): Promise<T | null> {
    const now = Date.now();
    const { metricCache } = this;
    const cached = metricCache.get(key) as MetricCacheEntry<T> | undefined;
    if (cached && now < cached.expiresAt) return cached.value;
    const value = await fetcher();
    if (value !== null) {
      metricCache.set(key, { value, expiresAt: now + METRIC_CACHE_TTL_MS });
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

  private async describeJellyfin(baseUrl: string, apiKey: string): Promise<string | null> {
    if (!baseUrl || !apiKey) return null;
    const headers = this.jellyfinAuthHeaders(apiKey);
    const sessions = await fetchJsonTimed<JellyfinSessionResponse[]>(
      `${baseUrl}/Sessions`,
      headers
    );
    if (Array.isArray(sessions)) {
      const active = sessions.filter((s) => Boolean(s && s.NowPlayingItem)).length;
      if (active === 0) return 'Nobody is watching';
      return active === 1 ? 'One person is watching' : `${active} people are watching`;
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
    return totalTitles === null ? null : countOf(totalTitles, 'title', 'titles');
  }

  getDiskSpace(): { freeSpaceGB: number; totalSpaceGB: number } {
    const space = this.opts.readSpace();
    if (!space) return { freeSpaceGB: 0, totalSpaceGB: 0 };
    return {
      freeSpaceGB: toGB(space.freeBytes, 1),
      totalSpaceGB: toGB(space.totalBytes, 0),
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
      status: vpn.status,
      detail: vpn.detail,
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
    const [ok, isKeyWrong, detail] = await Promise.all([
      this.jellyfin.ping(),
      apiKey
        ? probeHttp(`${url}/System/Info`, this.jellyfinAuthHeaders(apiKey)).then((p) => p.authError)
        : false,
      this.describeJellyfin(url, apiKey),
    ]);
    return {
      id: 'jellyfin',
      name: 'Jellyfin',
      status: ok && !isKeyWrong ? 'healthy' : 'warning',
      detail: probeDetail(
        { ok: ok && !isKeyWrong, authError: ok && isKeyWrong },
        detail ?? CONNECTED
      ),
      url,
    };
  }

  private async checkQbit(): Promise<LiveServiceHealth> {
    const url = this.opts.services.qbitUrl;
    const [ping, transfer] = await Promise.all([this.qbit.ping(), this.qbit.getTransferInfo()]);
    const speed = transfer?.dl_info_speed ?? 0;
    return {
      id: 'qbit',
      name: 'qBittorrent',
      status: ping.ok ? 'healthy' : 'warning',
      detail: !ping.ok
        ? ping.error || NO_ANSWER
        : speed > 0
          ? `Downloading at ${formatBytesPerSec(speed)}`
          : CONNECTED,
      url,
    };
  }

  private async checkSonarr(apiKey: string): Promise<LiveServiceHealth> {
    const { probe, count } = await this.checkArr(this.opts.services.sonarrUrl, 'series', apiKey);
    return {
      id: 'sonarr',
      name: 'Sonarr',
      status: probe.ok ? 'healthy' : 'warning',
      detail: probeDetail(probe, count === null ? CONNECTED : countOf(count, 'show', 'shows')),
      url: this.opts.services.sonarrUrl,
    };
  }

  private async checkRadarr(apiKey: string): Promise<LiveServiceHealth> {
    const { probe, count } = await this.checkArr(this.opts.services.radarrUrl, 'movie', apiKey);
    return {
      id: 'radarr',
      name: 'Radarr',
      status: probe.ok ? 'healthy' : 'warning',
      detail: probeDetail(probe, count === null ? CONNECTED : countOf(count, 'movie', 'movies')),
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
    return {
      id: 'prowlarr',
      name: 'Prowlarr',
      status: probe.ok && indexers?.length !== 0 ? 'healthy' : 'warning',
      detail: probeDetail(probe, formatProwlarrDetail(indexers)),
      fixInService: probe.ok,
      url,
    };
  }

  private async checkBazarr(apiKey: string): Promise<LiveServiceHealth> {
    const url = this.opts.services.bazarrUrl;
    const [probe, providers] = await Promise.all([
      probeHttp(`${url}/api/system/status`, { 'X-API-KEY': apiKey }),
      this.getCachedMetric('bazarr-providers', () => fetchBazarrProviderSummary(url, apiKey)),
    ]);
    return {
      id: 'bazarr',
      name: 'Bazarr',
      status: probe.ok && providers?.healthy !== 0 ? 'healthy' : 'warning',
      detail: probeDetail(probe, formatBazarrDetail(providers)),
      fixInService: probe.ok,
      url,
    };
  }

  private async checkSeerr(): Promise<{ card: LiveServiceHealth; seasonsMatch: boolean }> {
    const url = this.opts.services.seerrUrl;
    let keyRejected = false;
    const [ping, seasonsMatch] = await Promise.all([
      this.seerr.ping(),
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
    };
    return {
      seasonsMatch,
      card: {
        id: 'seerr',
        name: 'Seerr',
        status: probe.ok ? 'healthy' : 'warning',
        detail: probeDetail(probe, CONNECTED),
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
      status: answer ? 'healthy' : 'warning',
      detail: answer ? address : NO_ANSWER,
    };
  }
}
