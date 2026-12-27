import { arrRequest, ArrSource, isMovieFormat } from './arrRequest.js';
import type { JellyfinClient } from './jellyfinClient.js';
import type { QbitClient } from './qbitClient.js';
import type { SeerrClient } from './seerrClient.js';
import type { ServiceKeyLoader } from './serviceKeyLoader.js';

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
}

/** What a download of this app has put into the library. */
export interface OwnDownload {
  /** Id in Sonarr or Radarr. */
  arrId?: number;
  /** Null for movies. */
  season: number | null;
  /** The episodes nobody waits for anymore. Null for the whole season. */
  episodeIds: number[] | null;
  libraryFileIds: number[];
}

/** Files in the library, by the episodes in them. */
export interface LibraryFilesQuery {
  arrId?: number;
  /** Null for movies. */
  episodeIds: number[] | null;
  /** Files that stay. */
  except?: number[];
}

interface LibraryFile {
  id: number;
  size?: number;
  seasonNumber?: number;
}

interface ArrTitle {
  id: number;
  title: string;
  tmdbId?: number;
  tvdbId?: number;
  monitored: boolean;
  seasons?: { seasonNumber: number; monitored: boolean; statistics?: { episodeFileCount?: number } }[];
}

interface HistoryRecord {
  eventType?: string;
  downloadId?: string;
  episodeId?: number;
  date?: string;
  data?: { fileId?: string };
}

interface QueueRecord {
  id: number;
  seriesId?: number;
  movieId?: number;
  seasonNumber?: number;
  episodeId?: number;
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
  private dropCopies: (sizes: number[]) => Promise<void> = async () => {};

  constructor(
    private readonly urls: Record<ArrSource, string>,
    private readonly keyLoader: ServiceKeyLoader,
    private readonly qbit: QbitClient,
    private readonly seerr: SeerrClient,
    private readonly jellyfin: JellyfinClient,
    private hasOtherActiveDownloads?: (target: RemovalTarget) => boolean
  ) {}

  setActiveDownloadChecker(checker: (target: RemovalTarget) => boolean): void {
    this.hasOtherActiveDownloads ??= checker;
  }

  /** Torrents that keep sharing hold a second copy of a file. It goes with the first one. */
  setCopyRemover(dropCopies: (sizes: number[]) => Promise<void>): void {
    this.dropCopies = dropCopies;
  }

  /** Deletes what a download of this app has added, and nothing from any other download. */
  async cancelOwn(target: RemovalTarget, download: OwnDownload): Promise<void> {
    const { arrId, season, episodeIds, libraryFileIds } = download;
    const scope = await this.findScope(target, season === null ? [] : [season], arrId);
    if (!scope) {
      if (!this.hasOtherActiveDownloads?.(target)) await this.forgetRequest(target);
      return;
    }
    if (episodeIds) await this.unmonitorEpisodes(episodeIds);
    else await this.stopMonitoring(scope);
    const files = await this.listLibraryFiles(scope);
    await this.deleteLibraryFiles(scope, files.filter((f) => libraryFileIds.includes(f.id)));
    await this.dropTitleWhenEmpty(scope, target);
    await this.refreshJellyfin();
  }

  /** How much is free once `deleteFiles` is done. */
  async measureFiles(target: RemovalTarget, query: LibraryFilesQuery): Promise<number> {
    const scope = await this.findScope(target, [], query.arrId);
    if (!scope) return 0;
    const files = await this.findFiles(scope, query);
    return files.reduce((sum, f) => sum + (f.size ?? 0), 0);
  }

  /** Makes room for a new release. The title itself stays in Sonarr and Radarr. */
  async deleteFiles(target: RemovalTarget, query: LibraryFilesQuery): Promise<void> {
    const scope = await this.findScope(target, [], query.arrId);
    if (!scope) return;
    const files = await this.findFiles(scope, query);
    if (files.length === 0) return;
    // Otherwise Sonarr and Radarr look for the missing files by themselves
    if (query.episodeIds) await this.unmonitorEpisodes(query.episodeIds);
    else await this.stopMonitoring(scope);
    await this.deleteLibraryFiles(scope, files);
    await this.refreshJellyfin();
  }

  /** Only files that hold nothing but these episodes. */
  private async findFiles(
    scope: Scope,
    { episodeIds, except = [] }: LibraryFilesQuery
  ): Promise<LibraryFile[]> {
    const files = (await this.listLibraryFiles(scope)).filter((f) => !except.includes(f.id));
    if (scope.source === 'radarr') return files;
    const wanted = new Set(episodeIds);
    const episodes = await this.request<{ id: number; episodeFileId: number }[]>(
      'sonarr',
      `episode?seriesId=${scope.media.id}`
    );
    return files.filter((f) => {
      const inside = episodes.filter((e) => e.episodeFileId === f.id);
      return inside.length > 0 && inside.every((e) => wanted.has(e.id));
    });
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
    if (download.torrentHashes.length > 0) {
      await this.cancelTorrents(scope, target, download.torrentHashes);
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

    const torrents = await this.findTorrents(scope);
    await this.removeFromQueue(scope, torrents.queue, { blocklist: false });
    await this.qbit.deleteTorrents([...torrents.active], true);
    // Re-check for grabs that landed while the torrents were being removed
    const late = await this.findTorrents(scope, [...torrents.active]);
    const lateOnly = [...late.active].filter((h) => !torrents.active.has(h));
    if (late.queue.length > 0) {
      await this.removeFromQueue(scope, late.queue, { blocklist: false });
    }
    if (lateOnly.length > 0) {
      await this.qbit.deleteTorrents(lateOnly, true);
    }
    const allHashes = new Set([...torrents.active, ...late.active]);
    // Read again, because an import may have finished while the torrents were being removed
    await this.deleteImportedFiles(scope, allHashes);

    await this.dropTitleWhenEmpty(scope, target);
    await this.refreshJellyfin();
  }

  /** Other downloads of the same season go on. */
  private async cancelTorrents(
    scope: Scope,
    target: RemovalTarget,
    torrentHashes: string[]
  ): Promise<void> {
    const hashes = new Set(torrentHashes.map((h) => h.toLowerCase()));
    const queue = (await this.readQueue(scope.source)).filter((r) => hashes.has(hashOf(r)));
    if (scope.source === 'radarr') {
      await this.stopMonitoring(scope);
    } else {
      const grabbed = (await this.readHistory(scope)).filter((r) => hashes.has(hashOf(r)));
      const ids = [...queue, ...grabbed].flatMap((r) => r.episodeId ?? []);
      if (ids.length > 0) await this.unmonitorEpisodes([...new Set(ids)]);
      else await this.stopMonitoring(scope);
    }
    await this.removeFromQueue(scope, queue, { blocklist: false });
    await this.qbit.deleteTorrents([...hashes], true);
    // Read again, because an import may have finished while the torrents were being removed
    await this.deleteImportedFiles(scope, hashes);
    await this.dropTitleWhenEmpty(scope, target);
    await this.refreshJellyfin();
  }

  /** Makes room for another release. Sonarr and Radarr do not choose the same one again. */
  async clear(target: RemovalTarget, download: RunningDownload): Promise<void> {
    const scope = await this.findScope(target, download.seasons);
    if (!scope) return;

    // Only releases that are in the queue can be blocked, and it can be a minute late
    await this.request(scope.source, 'command', {
      method: 'POST',
      body: { name: 'RefreshMonitoredDownloads' },
    });
    await this.waitForCommands(scope.source, (c) => c.name === 'RefreshMonitoredDownloads');

    if (download.torrentHashes.length > 0) {
      const hashes = new Set(download.torrentHashes.map((h) => h.toLowerCase()));
      const queue = (await this.readQueue(scope.source)).filter((r) => hashes.has(hashOf(r)));
      await this.removeFromQueue(scope, queue, { blocklist: true });
      await this.qbit.deleteTorrents([...hashes], true);
      return;
    }
    const torrents = await this.findTorrents(scope);
    await this.removeFromQueue(scope, torrents.queue, { blocklist: true });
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
    // A finished pack only holds copies by now, so it goes too
    const otherHashes = otherTorrents?.active ?? new Set<string>();
    const safeQueue = torrents.queue.filter((r) => {
      const h = hashOf(r);
      return !h || !otherHashes.has(h);
    });
    await this.removeFromQueue(scope, safeQueue, { blocklist: false });
    const safeToDelete = [...torrents.all].filter((h) => !otherHashes.has(h));
    await this.qbit.deleteTorrents(safeToDelete, true);

    const files = await this.listLibraryFiles(scope);
    await this.deleteLibraryFiles(scope, files.filter((f) => f.seasonNumber === seasonNumber));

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
    const files = await this.listLibraryFiles(scope);
    await this.qbit.deleteTorrents([...torrents.all], true);
    await this.deleteMedia(scope);
    await this.dropCopies(files.flatMap((f) => f.size ?? []));
    await this.forgetRequest(target);
    await this.refreshJellyfin();
  }

  private async findScope(
    target: RemovalTarget,
    seasons: number[],
    arrId?: number
  ): Promise<Scope | null> {
    if (!target.tmdbId || target.tmdbId <= 0) return null;
    const source: ArrSource = isMovieFormat(target.format) ? 'radarr' : 'sonarr';
    const all = await this.request<ArrTitle[]>(source, source === 'radarr' ? 'movie' : 'series');
    let media = all.find((m) => m.id === arrId) ?? all.find((m) => m.tmdbId === target.tmdbId);
    if (!media && source === 'sonarr') {
      // Sonarr only knows the TVDB number of some series
      const tvdbId = await this.seerr.getTvdbId(target.tmdbId).catch(() => null);
      media = tvdbId ? all.find((m) => m.tvdbId === tvdbId) : undefined;
    }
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
    queue: QueueRecord[],
    { blocklist }: { blocklist: boolean }
  ): Promise<void> {
    // A season pack has one record per episode. Removing one of them removes the torrent.
    const onePerTorrent = new Map(queue.map((r) => [hashOf(r) || `id-${r.id}`, r.id]));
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

  private unmonitorEpisodes(episodeIds: number[]): Promise<unknown> {
    if (episodeIds.length === 0) return Promise.resolve();
    return this.request('sonarr', 'episode/monitor', {
      method: 'PUT',
      body: { episodeIds, monitored: false },
    });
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

  private async deleteImportedFiles(scope: Scope, hashes: Set<string>): Promise<void> {
    const imported = new Set(
      (await this.readHistory(scope))
        .filter((r) => r.eventType === 'downloadFolderImported' && hashes.has(hashOf(r)))
        .map((r) => Number(r.data?.fileId))
    );
    if (imported.size === 0) return;
    const files = await this.listLibraryFiles(scope);
    await this.deleteLibraryFiles(scope, files.filter((f) => imported.has(f.id)));
  }

  private listLibraryFiles({ source, media }: Scope): Promise<LibraryFile[]> {
    return source === 'radarr'
      ? this.request('radarr', `moviefile?movieId=${media.id}`)
      : this.request('sonarr', `episodefile?seriesId=${media.id}`);
  }

  private async deleteLibraryFiles({ source }: Scope, files: LibraryFile[]): Promise<void> {
    if (files.length === 0) return;
    if (source === 'sonarr') {
      const episodeFileIds = files.map((f) => f.id);
      await this.request('sonarr', 'episodefile/bulk', { method: 'DELETE', body: { episodeFileIds } });
    } else {
      for (const { id } of files) {
        await this.request('radarr', `moviefile/${id}`, { method: 'DELETE' });
      }
    }
    await this.dropCopies(files.flatMap((f) => f.size ?? []));
  }

  /** A title without files and without anything left to download has no reason to stay. */
  private async dropTitleWhenEmpty(scope: Scope, target: RemovalTarget): Promise<void> {
    if (this.hasOtherActiveDownloads?.(target)) return;
    const files = await this.listLibraryFiles(scope);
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
