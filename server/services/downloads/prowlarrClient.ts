import { arrRequest, fetchFrom } from '../arrRequest.js';
import { TorrentSource } from '../qbitClient.js';
import { ServiceKeyLoader } from '../serviceKeyLoader.js';

const SEARCH_TIMEOUT_MS = 60_000;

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
    private readonly baseUrl: string,
    private readonly keyLoader: ServiceKeyLoader
  ) {}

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

  /** Reads the shared seeder floor configured in Prowlarr, if all torrent indexers agree. */
  async getConfiguredMinSeeders(): Promise<number | null> {
    const [all, profiles] = await Promise.all([
      arrRequest<
        {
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
    const torrentIndexers = Array.isArray(all) ? all.filter((i) => i.protocol === 'torrent') : [];
    const profileList = Array.isArray(profiles) ? profiles : [];
    const values = new Set(
      torrentIndexers.map((i) => {
        const own = i.fields?.find((f) => f.name === 'torrentBaseSettings.appMinimumSeeders')?.value;
        return typeof own === 'number'
          ? own
          : profileList.find((p) => p.id === i.appProfileId)?.minimumSeeders ?? null;
      })
    );
    return values.size === 1 ? [...values][0] : null;
  }

  async search(
    query: string,
    opts: { indexerId: number; movie: boolean; signal?: AbortSignal }
  ): Promise<IndexerResult[]> {
    const params = new URLSearchParams({
      query,
      type: 'search',
      limit: '200',
      indexerIds: String(opts.indexerId),
    });
    // Movies and anime movies are often filed under series, so ask for both
    params.append('categories', '5000');
    if (opts.movie) params.append('categories', '2000');

    const timeout = AbortSignal.timeout(SEARCH_TIMEOUT_MS);
    const records = await arrRequest<SearchRecord[]>(
      `${this.baseUrl}/api/v1/search?${params}`,
      this.apiKey,
      {
        service: 'Prowlarr',
        signal: opts.signal ? AbortSignal.any([opts.signal, timeout]) : timeout,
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

  /** The links lead through Prowlarr, which the torrent client often cannot reach. */
  async fetchTorrent(result: IndexerResult): Promise<TorrentSource> {
    if (result.guid.startsWith('magnet:')) return { magnet: result.guid };
    const link = result.magnetUrl ?? result.downloadUrl;
    if (!link) throw new Error('This release has no download link');
    if (link.startsWith('magnet:')) return { magnet: link };

    const url = new URL(link);
    const base = new URL(this.baseUrl);
    url.protocol = base.protocol;
    url.host = base.host;
    const res = await fetchFrom('Prowlarr', url, {
      redirect: 'manual',
      signal: AbortSignal.timeout(30_000),
    });
    const location = res.headers.get('location');
    if (location?.startsWith('magnet:')) return { magnet: location };
    if (!res.ok) throw new Error(`${result.indexer} did not give the torrent (${res.status})`);
    return { file: await res.blob() };
  }
}
