import { arrRequest, ArrSource, isMovieFormat } from './arrRequest.js';
import { JellyfinClient } from './jellyfinClient.js';
import { QbitClient } from './qbitClient.js';
import { SeerrClient } from './seerrClient.js';
import { ServiceKeyLoader } from './serviceKeyLoader.js';

const REQUEST_TIMEOUT_MS = 30_000;
/** Searches usually take a few seconds. Some run for minutes, and nobody should wait that long. */
const COMMAND_WAIT_MS = 15_000;
/** One search grabs its torrents within a couple of minutes. Older ones belong to an earlier download. */
const SAME_DOWNLOAD_MS = 2 * 60_000;
const QUEUE_PAGE_SIZE = 1000;

export interface RemovalTarget {
  tmdbId: number;
  format: string;
  title: string;
}

/** What the viewer saw downloading. */
export interface RunningDownload {
  seasons: number[];
  torrentHashes: string[];
  /** Files that are in the library already, beyond those Sonarr and Radarr know the torrent of. */
  libraryFileIds?: number[];
}

interface ArrTitle {
  id: number;
  title: string;
  tmdbId?: number;
  monitored: boolean;
  seasons?: { seasonNumber: number; monitored: boolean; statistics?: { episodeFileCount?: number } }[];
}

interface HistoryRecord {
  eventType?: string;
  downloadId?: string;
  date?: string;
  data?: { fileId?: string };
}

interface QueueRecord {
  id: number;
  seriesId?: number;
  movieId?: number;
  seasonNumber?: number;
  downloadId?: string;
}

interface ArrCommand {
  name: string;
  status: string;
  body?: { seriesId?: number; movieIds?: number[] };
}

interface Scope {
  source: ArrSource;
  media: ArrTitle;
  /** Always empty for movies. */
  seasons: number[];
}

interface ScopeTorrents {
  /** Only what is downloading now, with the parts of it that are already added. */
  active: Set<string>;
  all: Set<string>;
  queue: QueueRecord[];
}

const hashOf = (record: { downloadId?: string }) => record.downloadId?.toLowerCase() ?? '';

/** Removes a running download, a season or a title, and nothing else. */
export class DownloadRemover {
  constructor(
    private readonly urls: Record<ArrSource, string>,
    private readonly keyLoader: ServiceKeyLoader,
    private readonly qbit: QbitClient,
    private readonly seerr: SeerrClient,
    private readonly jellyfin: JellyfinClient,
    private readonly keepsSeeding: () => boolean,
    private hasOtherActiveDownloads?: (target: RemovalTarget) => boolean
  ) {}

  setActiveDownloadChecker(checker: (target: RemovalTarget) => boolean): void {
    this.hasOtherActiveDownloads ??= checker;
  }

  /** Stops what is downloading and deletes its files, including episodes that were already added. */
  async cancel(target: RemovalTarget, download: RunningDownload): Promise<void> {
    const scope = await this.findScope(target, download.seasons);
    if (!scope) {
      if (!this.hasOtherActiveDownloads?.(target)) {
        await this.forgetRequest(target);
      }
      return;
    }
    await this.stopMonitoring(scope);
    // A search that is still running can start a torrent after the removal
    await this.waitForCommands(scope.source, ({ name, body }) =>
      /Search$/.test(name) &&
      Boolean(
        scope.source === 'radarr'
          ? body?.movieIds?.includes(scope.media.id)
          : body?.seriesId === scope.media.id
      )
    );

    const torrents = await this.findTorrents(scope, download.torrentHashes);
    await this.removeFromQueue(scope, torrents, { blocklist: false });
    await this.qbit.deleteTorrents([...torrents.active], true);
    // Re-check for grabs that landed while the torrents were being removed
    const late = await this.findTorrents(scope, [...torrents.active]);
    const lateOnly = [...late.active].filter((h) => !torrents.active.has(h));
    if (late.queue.length > 0) {
      await this.removeFromQueue(scope, late, { blocklist: false });
    }
    if (lateOnly.length > 0) {
      await this.qbit.deleteTorrents(lateOnly, true);
    }
    const allHashes = new Set([...torrents.active, ...late.active]);
    // Read again, because an import may have finished while the torrents were being removed
    await this.deleteImportedFiles(scope, allHashes, download.libraryFileIds);

    await this.dropTitleWhenEmpty(scope, target);
    await this.refreshJellyfin();
  }

  /** Makes room for another release. Sonarr and Radarr do not choose the same one again. */
  async clear(target: RemovalTarget, download: RunningDownload): Promise<void> {
    const scope = await this.findScope(target, download.seasons);
    if (!scope) throw new Error('This title is no longer downloading');

    // Only releases that are in the queue can be blocked, and it can be a minute late
    await this.request(scope.source, 'command', {
      method: 'POST',
      body: { name: 'RefreshMonitoredDownloads' },
    });
    await this.waitForCommands(scope.source, (c) => c.name === 'RefreshMonitoredDownloads');

    const torrents = await this.findTorrents(scope, download.torrentHashes);
    await this.removeFromQueue(scope, torrents, { blocklist: true });
    await this.qbit.deleteTorrents([...torrents.active], true);
  }

  async deleteSeason(target: RemovalTarget, seasonNumber: number): Promise<void> {
    const scope = await this.findScope(target, [seasonNumber]);
    if (!scope) throw new Error('This title was not found in Sonarr');

    await this.stopMonitoring(scope);
    const torrents = await this.findTorrents(scope);
    const otherSeasons = (scope.media.seasons ?? [])
      .filter(
        (s) =>
          s.seasonNumber !== seasonNumber &&
          (s.monitored || (s.statistics?.episodeFileCount ?? 0) > 0)
      )
      .map((s) => s.seasonNumber);
    const otherTorrents =
      otherSeasons.length > 0
        ? await this.findTorrents({ ...scope, seasons: otherSeasons })
        : null;
    const otherHashes = otherTorrents?.all ?? new Set<string>();
    const safeQueue = torrents.queue.filter((r) => {
      const h = hashOf(r);
      return !h || !otherHashes.has(h);
    });
    await this.removeFromQueue(scope, { ...torrents, queue: safeQueue }, { blocklist: false });
    const safeToDelete = [...this.removable(torrents)].filter((h) => !otherHashes.has(h));
    await this.qbit.deleteTorrents(safeToDelete, true);

    const files = await this.listEpisodeFiles(scope);
    await this.deleteEpisodeFiles(files.filter((f) => f.seasonNumber === seasonNumber).map((f) => f.id));

    await this.dropTitleWhenEmpty(scope, target);
    await this.refreshJellyfin();
  }

  async deleteTitle(target: RemovalTarget): Promise<void> {
    const scope = await this.findScope(target, []);
    if (!scope) {
      const manager = isMovieFormat(target.format) ? 'Radarr' : 'Sonarr';
      throw new Error(`Nothing was deleted, because this title is not in ${manager}`);
    }
    const everySeason = (scope.media.seasons ?? []).map((s) => s.seasonNumber);
    const torrents = await this.findTorrents({ ...scope, seasons: everySeason });
    await this.qbit.deleteTorrents([...this.removable(torrents)], true);
    await this.deleteMedia(scope);
    await this.forgetRequest(target);
    await this.refreshJellyfin();
  }

  /** Finished torrents stay when they should keep seeding. */
  private removable(torrents: ScopeTorrents): Set<string> {
    return this.keepsSeeding() ? torrents.active : torrents.all;
  }

  private async findScope(target: RemovalTarget, seasons: number[]): Promise<Scope | null> {
    if (!target.tmdbId || target.tmdbId <= 0) return null;
    const source: ArrSource = isMovieFormat(target.format) ? 'radarr' : 'sonarr';
    const all = await this.request<ArrTitle[]>(source, source === 'radarr' ? 'movie' : 'series');
    const media = all.find((m) => m.tmdbId === target.tmdbId);
    if (!media) return null;

    // Without a season the search is still running, so it is about what was asked for but is not there yet
    const waiting = (media.seasons ?? [])
      .filter((s) => s.monitored && !s.statistics?.episodeFileCount)
      .map((s) => s.seasonNumber);
    return { source, media, seasons: source === 'radarr' ? [] : seasons.length > 0 ? seasons : waiting };
  }

  private async readQueue(source: ArrSource): Promise<QueueRecord[]> {
    const all: QueueRecord[] = [];
    for (let page = 1; ; page++) {
      const res = await this.request<{ records?: QueueRecord[]; totalRecords?: number }>(
        source,
        `queue?page=${page}&pageSize=${QUEUE_PAGE_SIZE}`
      );
      const records = res.records ?? [];
      all.push(...records);
      if (records.length === 0) break;
      if (res.totalRecords !== undefined && all.length >= res.totalRecords) break;
      if (res.totalRecords === undefined && records.length < QUEUE_PAGE_SIZE) break;
    }
    return all;
  }

  private async findTorrents(scope: Scope, seenHashes: string[] = []): Promise<ScopeTorrents> {
    const [history, queueRecords, torrents] = await Promise.all([
      this.readHistory(scope),
      this.readQueue(scope.source),
      this.qbit.getTorrents(),
    ]);
    const ownQueue = queueRecords.filter((r) =>
      scope.source === 'radarr'
        ? r.movieId === scope.media.id
        : r.seriesId === scope.media.id && scope.seasons.includes(r.seasonNumber ?? -1)
    );
    const seen = seenHashes.map((h) => h.toLowerCase());
    const grabs = history.filter((r) => r.eventType === 'grabbed' && r.downloadId);
    // The queue can be a minute late, while the history lists every torrent right away.
    // A torrent that was seen running can be finished by now.
    const running = new Set([
      ...seen,
      ...torrents.filter((t) => t.progress < 1).map((t) => t.hash.toLowerCase()),
      ...ownQueue.map(hashOf),
    ]);
    const matchingDates = grabs
      .filter((r) => running.has(hashOf(r)))
      .map((r) => Date.parse(r.date ?? ''))
      .filter(Number.isFinite);
    const startedAt = matchingDates.length > 0 ? Math.max(...matchingDates) : null;
    const active = grabs.filter((r) => {
      if (running.has(hashOf(r))) return true;
      if (startedAt === null) return false;
      const grabbedAt = Date.parse(r.date ?? '');
      return Number.isFinite(grabbedAt) && Math.abs(grabbedAt - startedAt) <= SAME_DOWNLOAD_MS;
    });
    const hashes = (records: { downloadId?: string }[]) =>
      new Set(records.map(hashOf).filter(Boolean));
    return {
      active: new Set([...seen, ...hashes([...ownQueue, ...active])]),
      all: hashes([...ownQueue, ...grabs]),
      queue: ownQueue,
    };
  }

  private async readHistory(scope: Scope): Promise<HistoryRecord[]> {
    const { id } = scope.media;
    if (scope.source === 'radarr') {
      return this.request<HistoryRecord[]>('radarr', `history/movie?movieId=${id}`);
    }
    const perSeason = await Promise.all(
      scope.seasons.map((season) =>
        this.request<HistoryRecord[]>('sonarr', `history/series?seriesId=${id}&seasonNumber=${season}`)
      )
    );
    return perSeason.flat();
  }

  private async removeFromQueue(
    scope: Scope,
    torrents: ScopeTorrents,
    { blocklist }: { blocklist: boolean }
  ): Promise<void> {
    // A season pack has one record per episode. Removing one of them removes the torrent.
    const onePerTorrent = new Map(torrents.queue.map((r) => [hashOf(r) || `id-${r.id}`, r.id]));
    if (onePerTorrent.size === 0) return;
    await this.request(
      scope.source,
      `queue/bulk?removeFromClient=true&blocklist=${blocklist}&skipRedownload=true`,
      { method: 'DELETE', body: { ids: [...onePerTorrent.values()] } }
    );
  }

  private async stopMonitoring(scope: Scope): Promise<void> {
    const { source, media } = scope;
    const body =
      source === 'radarr'
        ? { ...media, monitored: false }
        : {
            ...media,
            seasons: (media.seasons ?? []).map((s) =>
              scope.seasons.includes(s.seasonNumber) ? { ...s, monitored: false } : s
            ),
          };
    await this.request(source, `${source === 'radarr' ? 'movie' : 'series'}/${media.id}`, {
      method: 'PUT',
      body,
    });
    media.monitored = body.monitored;
    media.seasons = body.seasons;
  }

  private async waitForCommands(
    source: ArrSource,
    matches: (command: ArrCommand) => boolean
  ): Promise<void> {
    const deadline = Date.now() + COMMAND_WAIT_MS;
    while (Date.now() < deadline) {
      const commands = await this.request<ArrCommand[]>(source, 'command');
      const running = commands.some(
        (c) => (c.status === 'queued' || c.status === 'started') && matches(c)
      );
      if (!running) return;
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  }

  private async deleteImportedFiles(
    scope: Scope,
    hashes: Set<string>,
    libraryFileIds: number[] = []
  ): Promise<void> {
    const imported = new Set([
      ...libraryFileIds,
      ...(await this.readHistory(scope))
        .filter((r) => r.eventType === 'downloadFolderImported' && hashes.has(hashOf(r)))
        .map((r) => Number(r.data?.fileId)),
    ]);
    if (imported.size === 0) return;

    if (scope.source === 'sonarr') {
      const files = await this.listEpisodeFiles(scope);
      await this.deleteEpisodeFiles(files.map((f) => f.id).filter((id) => imported.has(id)));
      return;
    }
    const files = await this.request<{ id: number }[]>('radarr', `moviefile?movieId=${scope.media.id}`);
    for (const { id } of files.filter((f) => imported.has(f.id))) {
      await this.request('radarr', `moviefile/${id}`, { method: 'DELETE' });
    }
  }

  private listEpisodeFiles(scope: Scope): Promise<{ id: number; seasonNumber: number }[]> {
    return this.request('sonarr', `episodefile?seriesId=${scope.media.id}`);
  }

  private async deleteEpisodeFiles(episodeFileIds: number[]): Promise<void> {
    if (episodeFileIds.length === 0) return;
    await this.request('sonarr', 'episodefile/bulk', { method: 'DELETE', body: { episodeFileIds } });
  }

  /** A title without files and without anything left to download has no reason to stay. */
  private async dropTitleWhenEmpty(scope: Scope, target: RemovalTarget): Promise<void> {
    if (this.hasOtherActiveDownloads?.(target)) return;
    const files =
      scope.source === 'radarr'
        ? await this.request<unknown[]>('radarr', `moviefile?movieId=${scope.media.id}`)
        : await this.listEpisodeFiles(scope);
    const stillWanted = scope.media.seasons?.some((s) => s.seasonNumber > 0 && s.monitored) ?? false;
    if (files.length > 0 || stillWanted) return;
    await this.deleteMedia(scope);
    await this.forgetRequest(target);
  }

  private async deleteMedia({ source, media }: Scope): Promise<void> {
    const path =
      source === 'radarr'
        ? `movie/${media.id}?deleteFiles=true&addImportExclusion=false`
        : `series/${media.id}?deleteFiles=true&addImportListExclusion=false`;
    await this.request(source, path, { method: 'DELETE' });
  }

  private forgetRequest({ tmdbId, format }: RemovalTarget): Promise<void> {
    if (!tmdbId || tmdbId <= 0) return Promise.resolve();
    return this.seerr.deleteMediaRecordByTmdb(tmdbId, isMovieFormat(format) ? 'movie' : 'tv');
  }

  private async refreshJellyfin(): Promise<void> {
    const { jellyfin } = this.keyLoader.getKeys();
    if (!jellyfin) return;
    // The files are already gone. Jellyfin notices it with its next scan if this one fails.
    await this.jellyfin.refreshLibrary(jellyfin).catch(() => {});
  }

  private request<T = unknown>(
    source: ArrSource,
    path: string,
    opts: { method?: string; body?: unknown } = {}
  ): Promise<T> {
    const apiKey = this.keyLoader.getKeys()[source];
    if (!apiKey) throw new Error(`${source === 'sonarr' ? 'Sonarr' : 'Radarr'} is not connected`);
    return arrRequest<T>(`${this.urls[source]}/api/v3/${path}`, apiKey, {
      ...opts,
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  }
}
