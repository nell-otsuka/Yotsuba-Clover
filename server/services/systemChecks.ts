const PROBE_TIMEOUT_MS = 3500;

export const CONNECTED = 'Connected';
export const NO_ANSWER = 'Does not answer';

export interface LiveServiceHealth {
  id: string;
  name: string;
  status: 'healthy' | 'warning' | 'unknown';
  detail: string;
  url?: string;
  /** It answers, but something has to be set in the service itself. */
  fixInService?: boolean;
}

export interface HttpProbeResult {
  ok: boolean;
  authError?: boolean;
}

interface BazarrProvidersResponse {
  data?: { name?: string; status?: string; retry?: string }[];
}

interface BazarrSettingsResponse {
  general?: { enabled_providers?: string[] };
}

export interface ProwlarrIndexerResponse {
  name?: string;
  enable?: boolean;
}

export interface JellyfinSessionResponse {
  NowPlayingItem?: unknown;
}

export interface JellyfinItemCountsResponse {
  MovieCount?: number;
  SeriesCount?: number;
}

export async function probeHttp(
  url: string,
  headers?: Record<string, string>
): Promise<HttpProbeResult> {
  try {
    const res = await fetch(url, { headers, signal: AbortSignal.timeout(PROBE_TIMEOUT_MS) });
    void res.body?.cancel().catch(() => {});
    return { ok: res.ok, authError: res.status === 401 || res.status === 403 };
  } catch {
    return { ok: false };
  }
}

/** Services that are off are not asked. */
export function whenOn<T>(address: string, ask: () => Promise<T>): Promise<T | null> {
  return address ? ask() : Promise.resolve(null);
}

export async function fetchJsonTimed<T>(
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

export function probeDetail(probe: HttpProbeResult, okDetail: string): string {
  if (probe.ok) return okDetail;
  return probe.authError ? 'The API key is wrong' : NO_ANSWER;
}

export function countOf(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

function formatIndexerNames(names: string[]): string {
  if (names.length <= 3) return names.join(', ');
  return `${names.slice(0, 3).join(', ')} and ${names.length - 3} more`;
}

export function formatBytesPerSec(bytesPerSec: number): string {
  if (!Number.isFinite(bytesPerSec) || bytesPerSec <= 0) return '0 KB/s';
  const mb = bytesPerSec / (1024 * 1024);
  if (mb >= 1) return `${Number(mb.toFixed(1))} MB/s`;
  return `${Math.max(1, Math.round(bytesPerSec / 1024))} KB/s`;
}

export function formatProwlarrDetail(indexers: string[] | null): string {
  if (indexers === null) return CONNECTED;
  if (indexers.length === 0) return 'No torrent site is turned on';
  return `Searches ${formatIndexerNames(indexers)}`;
}

export function formatBazarrDetail(
  providers: { healthy: number; total: number } | null
): string {
  if (providers === null) return CONNECTED;
  if (providers.total === 0) return 'No subtitle site is turned on';
  if (providers.healthy === 0) return 'No subtitle site works right now';
  if (providers.healthy === providers.total) {
    return `Searches ${countOf(providers.total, 'site', 'sites')}`;
  }
  return `${providers.healthy} of ${providers.total} sites work right now`;
}

export async function fetchBazarrProviderSummary(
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
