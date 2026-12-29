import { arrRequest, fetchFrom } from '../arrRequest.js';
import type { TorrentSource } from '../qbitClient.js';
import type { ServiceKeyLoader } from '../serviceKeyLoader.js';
import { Live, readLive } from '../../utils/live.js';
import {
  assertSafeExternalTorrentUrl,
  type ExternalTorrentRequester,
  isInOwnNetwork,
  readBoundedResponseBlob,
  requestExternalTorrentHop,
} from './safeTorrentFetch.js';

const SEARCH_TIMEOUT_MS = 60_000;
const MAX_REDIRECTS = 5;
const PROWLARR_LOCAL_PATH = /^\/\d+\/download\b/i;
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);

function isProwlarrLocalUrl(url: URL, base: URL): boolean {
  if (url.hostname.toLowerCase() === base.hostname.toLowerCase()) return true;
  if (PROWLARR_LOCAL_PATH.test(url.pathname) && (url.searchParams.has('apikey') || LOCAL_HOSTS.has(url.hostname))) {
    return true;
  }
  return false;
}

function normalizeTorrentHopUrl(url: URL, base: URL, refusal: string): URL {
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error(refusal);
  }
  if (isProwlarrLocalUrl(url, base)) {
    url.protocol = base.protocol;
    url.host = base.host;
  }
  return url;
}

export interface Indexer {
  id: number;
  name: string;
}

export interface IndexerResult {
  title: string;
  indexer: string;
  size: number;
  seeders: number;
  publishDate?: string;
  infoHash?: string;
  guid: string;
  downloadUrl?: string;
  magnetUrl?: string;
  categories: number[];
}

interface SearchRecord extends Omit<IndexerResult, 'categories'> {
  protocol?: string;
  categories?: { id: number }[];
}

export class ProwlarrClient {
  constructor(
    private readonly address: Live<string>,
    private readonly keyLoader: ServiceKeyLoader,
    private readonly requestExternal: ExternalTorrentRequester = requestExternalTorrentHop
  ) {}

  private get baseUrl(): string {
    return readLive(this.address);
  }

  private get apiKey(): string {
    const { prowlarr } = this.keyLoader.getKeys();
    if (!prowlarr) throw new Error('Prowlarr is not connected');
    return prowlarr;
  }

  async getIndexers(): Promise<Indexer[]> {
    const all = await arrRequest<(Indexer & { enable: boolean; protocol: string })[]>(
      `${this.baseUrl}/api/v1/indexer`,
      this.apiKey,
      { service: 'Prowlarr', signal: AbortSignal.timeout(10_000) }
    );
    return all
      .filter((i) => i.enable && i.protocol === 'torrent')
      .map(({ id, name }) => ({ id, name }));
  }

  /** Reads the minimum seeder floor across enabled torrent indexers in Prowlarr. */
  async getConfiguredMinSeeders(): Promise<number | null> {
    const [all, profiles] = await Promise.all([
      arrRequest<
        {
          enable?: boolean;
          protocol?: string;
          appProfileId?: number;
          fields?: { name: string; value?: unknown }[];
        }[]
      >(`${this.baseUrl}/api/v1/indexer`, this.apiKey, {
        service: 'Prowlarr',
        signal: AbortSignal.timeout(10_000),
      }),
      arrRequest<{ id: number; minimumSeeders: number }[]>(
        `${this.baseUrl}/api/v1/appprofile`,
        this.apiKey,
        { service: 'Prowlarr', signal: AbortSignal.timeout(10_000) }
      ),
    ]);
    const torrentIndexers = Array.isArray(all)
      ? all.filter((i) => i.enable !== false && i.protocol === 'torrent')
      : [];
    const profileList = Array.isArray(profiles) ? profiles : [];
    const values = torrentIndexers
      .map((i) => {
        const own = i.fields?.find((f) => f.name === 'torrentBaseSettings.appMinimumSeeders')?.value;
        return typeof own === 'number'
          ? own
          : profileList.find((p) => p.id === i.appProfileId)?.minimumSeeders ?? null;
      })
      .filter((v): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0);
    return values.length > 0 ? Math.min(...values) : null;
  }

  async search(
    query: string,
    opts: { indexerId: number; movie: boolean; anime?: boolean; signal?: AbortSignal }
  ): Promise<IndexerResult[]> {
    const params = new URLSearchParams({
      query,
      type: 'search',
      limit: '200',
      indexerIds: String(opts.indexerId),
    });
    if (opts.movie) {
      params.append('categories', '2000');
      // Anime movies are often listed under the Anime category (5070) rather than Movies (2000)
      if (opts.anime) params.append('categories', '5070');
    } else {
      params.append('categories', '5000');
    }

    const records = await arrRequest<SearchRecord[]>(
      `${this.baseUrl}/api/v1/search?${params}`,
      this.apiKey,
      {
        service: 'Prowlarr',
        signal: opts.signal,
        timeoutMs: SEARCH_TIMEOUT_MS,
      }
    );
    return records
      .filter((r) => r.title && (r.protocol ?? 'torrent') === 'torrent')
      .map((r) => ({ ...r, categories: (r.categories ?? []).map((c) => c.id) }));
  }

  /** Prowlarr answers an empty list when a site is down, and only notes the failure here. */
  async hasFailedSince(indexerId: number, since: number): Promise<boolean> {
    const statuses = await arrRequest<{ indexerId: number; mostRecentFailure?: string }[]>(
      `${this.baseUrl}/api/v1/indexerstatus`,
      this.apiKey,
      { service: 'Prowlarr', signal: AbortSignal.timeout(10_000) }
    );
    return statuses.some(
      (s) => s.indexerId === indexerId && Date.parse(s.mostRecentFailure ?? '') >= since
    );
  }

  private async fetchTorrentHop(url: URL, base: URL, refusal: string) {
    const signal = AbortSignal.timeout(30_000);
    if (isProwlarrLocalUrl(url, base)) {
      const res = await fetchFrom('Prowlarr', url, { redirect: 'manual', signal });
      const location = res.headers.get('location');
      if (res.status < 200 || res.status >= 300) {
        await res.body?.cancel().catch(() => {});
        return { status: res.status, location, blob: () => Promise.resolve(new Blob()) };
      }
      return {
        status: res.status,
        location,
        blob: () => readBoundedResponseBlob(res, refusal),
      };
    }
    assertSafeExternalTorrentUrl(url, refusal);
    return this.requestExternal(url, refusal, signal);
  }

  /** Follows Prowlarr-local links and validated HTTP/HTTPS redirects while returning magnet links directly. */
  async fetchTorrent(result: IndexerResult): Promise<TorrentSource> {
    if (result.guid.startsWith('magnet:')) return { magnet: result.guid };
    const link = result.magnetUrl ?? result.downloadUrl;
    if (!link) throw new Error('This release has no download link');
    if (link.startsWith('magnet:')) return { magnet: link };

    const refusal = `${result.indexer} did not give the torrent. Pick another release.`;
    const base = new URL(this.baseUrl);
    let url = normalizeTorrentHopUrl(new URL(link, base), base, refusal);
    let isSentByProwlarr = false;

    for (let redirects = 0; redirects <= MAX_REDIRECTS; redirects++) {
      const isProwlarr = isProwlarrLocalUrl(url, base);
      if (isSentByProwlarr && !isProwlarr && isInOwnNetwork(url)) {
        // Prowlarr may open it, and does once it no longer sends others there
        throw new Error(`${result.indexer} is in your own network. Turn off Redirect for it in Prowlarr.`);
      }
      isSentByProwlarr = isProwlarr;
      const hop = await this.fetchTorrentHop(url, base, refusal);
      if (hop.status >= 300 && hop.status < 400) {
        if (!hop.location) throw new Error(refusal);
        if (hop.location.startsWith('magnet:')) return { magnet: hop.location };
        url = normalizeTorrentHopUrl(new URL(hop.location, url), base, refusal);
        continue;
      }
      if (hop.status < 200 || hop.status >= 300) throw new Error(refusal);
      return { file: await hop.blob() };
    }
    throw new Error(refusal);
  }
}
