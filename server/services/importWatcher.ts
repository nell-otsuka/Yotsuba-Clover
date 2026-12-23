import { JellyfinClient } from './jellyfinClient.js';
import { ServiceKeyLoader } from './serviceKeyLoader.js';

const POLL_MS = 10_000;
const IMPORTED_EVENT = 3;

type ArrSource = 'sonarr' | 'radarr';

/**
 * Sonarr and Radarr announce new files to Jellyfin by path. Jellyfin ignores that for the first
 * title of an empty library and takes about a minute otherwise, while a full refresh takes seconds.
 */
export class ImportWatcher {
  private readonly lastImport = new Map<ArrSource, number>();
  private checking = false;
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(
    private readonly urls: Record<ArrSource, string>,
    private readonly keyLoader: ServiceKeyLoader,
    private readonly jellyfin: JellyfinClient
  ) {}

  start(): void {
    if (this.timer) return;
    void this.check();
    this.timer = setInterval(() => void this.check(), POLL_MS);
    this.timer.unref();
  }

  stop(): void {
    if (!this.timer) return;
    clearInterval(this.timer);
    this.timer = null;
  }

  async check(): Promise<void> {
    if (this.checking) return;
    this.checking = true;
    try {
      const keys = this.keyLoader.getKeys();
      if (!keys.jellyfin) return;

      const newest = await Promise.all(
        (['sonarr', 'radarr'] as const).map(
          async (source) => [source, await this.newestImport(source, keys[source])] as const
        )
      );
      const fresh = newest.filter(([source, at]) => at > (this.lastImport.get(source) ?? 0));
      if (fresh.length === 0) return;

      await this.jellyfin.refreshLibrary(keys.jellyfin);
      // Only remembered after a successful refresh, so a failed one is tried again
      for (const [source, at] of fresh) this.lastImport.set(source, at);
    } catch {
      // Jellyfin is out of reach. The next check tries again.
    } finally {
      this.checking = false;
    }
  }

  private async newestImport(source: ArrSource, apiKey: string): Promise<number> {
    if (!apiKey) return 0;
    try {
      const res = await fetch(
        `${this.urls[source]}/api/v3/history?page=1&pageSize=1&sortKey=date&sortDirection=descending&eventType=${IMPORTED_EVENT}`,
        { headers: { 'X-Api-Key': apiKey }, signal: AbortSignal.timeout(8_000) }
      );
      if (!res.ok) return 0;
      const data = (await res.json()) as { records?: { date?: string }[] };
      return Date.parse(data.records?.[0]?.date ?? '') || 0;
    } catch {
      return 0;
    }
  }
}
