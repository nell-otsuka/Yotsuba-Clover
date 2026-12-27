import type { JellyfinClient } from './jellyfinClient.js';
import type { ServiceKeyLoader } from './serviceKeyLoader.js';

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
      const fresh: (readonly [ArrSource, number])[] = [];
      for (const [source, at] of newest) {
        if (at === null) continue;
        // Seed baseline on first reachable read per source without scanning on server boot
        if (!this.lastImport.has(source)) {
          this.lastImport.set(source, at);
          continue;
        }
        if (at > this.lastImport.get(source)!) fresh.push([source, at]);
      }
      if (fresh.length === 0) return;

      await this.jellyfin.refreshLibrary(keys.jellyfin);
      // Only remembered after a successful refresh, so a failed one is tried again
      for (const [source, at] of fresh) this.lastImport.set(source, at);
    } catch (err) {
      console.warn('[importWatcher] could not refresh Jellyfin library:', err);
    } finally {
      this.checking = false;
    }
  }

  /** Advances the baseline after an external full Jellyfin refresh so imports are not scanned twice. */
  async acknowledge(): Promise<void> {
    const keys = this.keyLoader.getKeys();
    const newest = await Promise.all(
      (['sonarr', 'radarr'] as const).map(
        async (source) => [source, await this.newestImport(source, keys[source])] as const
      )
    );
    for (const [source, at] of newest) {
      if (at === null) continue;
      const prev = this.lastImport.get(source) ?? 0;
      this.lastImport.set(source, Math.max(prev, at));
    }
  }

  private async newestImport(source: ArrSource, apiKey: string): Promise<number | null> {
    if (!apiKey) return null;
    try {
      const res = await fetch(
        `${this.urls[source]}/api/v3/history?page=1&pageSize=1&sortKey=date&sortDirection=descending&eventType=${IMPORTED_EVENT}`,
        { headers: { 'X-Api-Key': apiKey }, signal: AbortSignal.timeout(8_000) }
      );
      if (!res.ok) {
        console.warn(`[importWatcher] ${source} history returned ${res.status}`);
        return null;
      }
      const data = (await res.json()) as { records?: { date?: string }[] };
      return Date.parse(data.records?.[0]?.date ?? '') || 0;
    } catch (err) {
      console.warn(`[importWatcher] could not read ${source} history:`, err);
      return null;
    }
  }
}
