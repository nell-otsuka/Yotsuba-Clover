import { arrRequest, ArrSource, isMovieFormat } from './arrRequest.js';
import { JellyfinClient } from './jellyfinClient.js';
import { QbitClient } from './qbitClient.js';
import { SeerrClient } from './seerrClient.js';
import { ServiceKeyLoader } from './serviceKeyLoader.js';

const REQUEST_TIMEOUT_MS = 30_000;
/** Searches usually take a few seconds. Some run for minutes, and nobody should wait that long. */
const COMMAND_WAIT_MS = 15_000;
/** One search grabs its torrents within minutes. Older ones belong to an earlier download. */
const SAME_DOWNLOAD_MS = 30 * 60_000;

export interface RemovalTarget {
  tmdbId: number;
  format: string;
  title: string;
}

/** What the viewer saw downloading. Both are empty while a search is still running. */
export interface RunningDownload {
  seasons: number[];
  torrentHash?: string;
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
    private readonly jellyfin: JellyfinClient
  ) {}

  /** Stops what is downloading and deletes its files, including episodes that were already added. */
  async cancel(target: RemovalTarget, download: RunningDownload): Promise<void> {
    const scope = await this.findScope(target, download.seasons);
    if (!scope) {
      await this.forgetRequest(target);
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

    const torrents = await this.findTorrents(scope, download.torrentHash);
    await this.removeFromQueue(scope, torrents, { blocklist: false });
    await this.qbit.deleteTorrents([...torrents.active], true);
    // Read again, because an import may have finished while the torrents were being removed
    await this.deleteImportedFiles(scope, torrents.active);

    await this.dropTitleWhenEmpty(scope, target);
    await this.refreshJellyfin();
  }

  /** Replaces only what is downloading, and does not pick the same release again. */
  async tryAnother(target: RemovalTarget, download: RunningDownload): Promise<void> {
    const scope = await this.findScope(target, download.seasons);
    if (!scope) throw new Error('This title is no longer downloading');

    // Only releases that are in the queue can be blocked, and it can be a minute late
    await this.request(scope.source, 'command', {
      method: 'POST',
      body: { name: 'RefreshMonitoredDownloads' },
    });
    await this.waitForCommands(scope.source, (c) => c.name === 'RefreshMonitoredDownloads');

    const torrents = await this.findTorrents(scope, download.torrentHash);
    await this.removeFromQueue(scope, torrents, { blocklist: true });
    await this.qbit.deleteTorrents([...torrents.active], true);

    const { id } = scope.media;
    const searches =
      scope.source === 'radarr'
        ? [{ name: 'MoviesSearch', movieIds: [id] }]
        : scope.seasons.map((seasonNumber) => ({ name: 'SeasonSearch', seriesId: id, seasonNumber }));
    for (const body of searches) await this.request(scope.source, 'command', { method: 'POST', body });
  }

  async deleteSeason(target: RemovalTarget, seasonNumber: number): Promise<void> {
    const scope = await this.findScope(target, [seasonNumber]);
    if (!scope) throw new Error('This title was not found in Sonarr');

    await this.stopMonitoring(scope);
    const torrents = await this.findTorrents(scope);
    await this.removeFromQueue(scope, torrents, { blocklist: false });
    await this.qbit.deleteTorrents([...torrents.all], true);

    const files = await this.listEpisodeFiles(scope);
    await this.deleteEpisodeFiles(files.filter((f) => f.seasonNumber === seasonNumber).map((f) => f.id));

    await this.dropTitleWhenEmpty(scope, target);
    await this.refreshJellyfin();
  }

  async deleteTitle(target: RemovalTarget): Promise<void> {
    const scope = await this.findScope(target, []);
    if (scope) {
      const everySeason = (scope.media.seasons ?? []).map((s) => s.seasonNumber);
      const torrents = await this.findTorrents({ ...scope, seasons: everySeason });
      await this.qbit.deleteTorrents([...torrents.all], true);
      await this.deleteMedia(scope);
    }
    await this.forgetRequest(target);
    await this.refreshJellyfin();
  }

  private async findScope(target: RemovalTarget, seasons: number[]): Promise<Scope | null> {
    const source: ArrSource = isMovieFormat(target.format) ? 'radarr' : 'sonarr';
    const all = await this.request<ArrTitle[]>(source, source === 'radarr' ? 'movie' : 'series');
    const title = target.title.toLowerCase();
    const media =
      all.find((m) => target.tmdbId > 0 && m.tmdbId === target.tmdbId) ??
      all.find((m) => (!m.tmdbId || !target.tmdbId) && m.title.toLowerCase() === title);
    if (!media) return null;

    // Without a season the search is still running, so it is about what was asked for but is not there yet
    const waiting = (media.seasons ?? [])
      .filter((s) => s.monitored && !s.statistics?.episodeFileCount)
      .map((s) => s.seasonNumber);
    return { source, media, seasons: source === 'radarr' ? [] : seasons.length > 0 ? seasons : waiting };
  }

  private async findTorrents(scope: Scope, seenHash?: string): Promise<ScopeTorrents> {
    const [history, queue, torrents] = await Promise.all([
      this.readHistory(scope),
      this.request<{ records?: QueueRecord[] }>(scope.source, 'queue?pageSize=1000'),
      this.qbit.getTorrents(),
    ]);
    const ownQueue = (queue.records ?? []).filter((r) =>
      scope.source === 'radarr'
        ? r.movieId === scope.media.id
        : r.seriesId === scope.media.id && scope.seasons.includes(r.seasonNumber ?? -1)
    );
    const grabs = history.filter((r) => r.eventType === 'grabbed' && r.downloadId);
    // The queue can be a minute late, while the history lists every torrent right away.
    // A torrent that was seen running can be finished by now.
    const running = new Set([
      ...(seenHash ? [seenHash.toLowerCase()] : []),
      ...torrents.filter((t) => t.progress < 1).map((t) => t.hash.toLowerCase()),
      ...ownQueue.map(hashOf),
    ]);
    const startedAt = Math.max(
      ...grabs.filter((r) => running.has(hashOf(r))).map((r) => Date.parse(r.date ?? ''))
    );
    const active = grabs.filter(
      (r) =>
        running.has(hashOf(r)) ||
        Math.abs(Date.parse(r.date ?? '') - startedAt) <= SAME_DOWNLOAD_MS
    );
    const hashes = (records: { downloadId?: string }[]) =>
      new Set(records.map(hashOf).filter(Boolean));
    return {
      active: hashes([...ownQueue, ...active]),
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

  private async deleteImportedFiles(scope: Scope, hashes: Set<string>): Promise<void> {
    const imported = new Set(
      (await this.readHistory(scope))
        .filter((r) => r.eventType === 'downloadFolderImported' && hashes.has(hashOf(r)))
        .map((r) => Number(r.data?.fileId))
    );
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
