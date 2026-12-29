import { arrRequest, isMovieFormat } from './arrRequest.js';
import type { ArrSource } from './arrRequest.js';
import {
  deleteScopeMedia,
  findExclusiveLibraryFiles,
  findScopeTorrents,
  hashOf,
  isStillWanted,
  listEpisodes,
  listScopeLibraryFiles,
  readArrHistory,
  readArrQueue,
  removeQueueEntries,
  REQUEST_TIMEOUT_MS,
  splitChosen,
  stopScopeMonitoring,
  unmonitorEpisodes,
  waitForArrCommands,
} from './downloadRemoverHelpers.js';
import type { ArrRequester, ArrTitle, LibraryFile, Scope, SeasonEpisodes } from './downloadRemoverHelpers.js';
import type { JellyfinClient } from './jellyfinClient.js';
import type { QbitClient } from './qbitClient.js';
import type { SeerrClient } from './seerrClient.js';
import type { ServiceKeyLoader } from './serviceKeyLoader.js';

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

/** Removes a running download, some episodes or a title, and nothing else. */
export class DownloadRemover {
  private hasOtherActiveDownloads: (target: RemovalTarget) => boolean = () => false;
  private dropCopies: (sizes: number[]) => Promise<void> = async () => {};
  private readonly apiRequest: ArrRequester = (source, path, opts) => this.request(source, path, opts);

  constructor(
    private readonly urls: Record<ArrSource, string>,
    private readonly keyLoader: ServiceKeyLoader,
    private readonly qbit: QbitClient,
    private readonly seerr: SeerrClient,
    private readonly jellyfin: JellyfinClient
  ) {}

  setActiveDownloadChecker(checker: (target: RemovalTarget) => boolean): void {
    this.hasOtherActiveDownloads = checker;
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
      if (!this.hasOtherActiveDownloads(target)) await this.forgetRequest(target);
      return;
    }
    if (episodeIds) await unmonitorEpisodes(this.apiRequest, episodeIds);
    else await stopScopeMonitoring(this.apiRequest, scope);
    const files = await listScopeLibraryFiles(this.apiRequest, scope);
    await this.deleteLibraryFiles(scope, files.filter((f) => libraryFileIds.includes(f.id)));
    await this.dropTitleWhenEmpty(scope, target);
    await this.refreshJellyfin();
  }

  /** How much is free once `deleteFiles` is done. */
  async measureFiles(target: RemovalTarget, query: LibraryFilesQuery): Promise<number> {
    const scope = await this.findScope(target, [], query.arrId);
    if (!scope) return 0;
    const files = await findExclusiveLibraryFiles(this.apiRequest, scope, query);
    return files.reduce((sum, f) => sum + (f.size ?? 0), 0);
  }

  /** Makes room for a new release. The title itself stays in Sonarr and Radarr. */
  async deleteFiles(target: RemovalTarget, query: LibraryFilesQuery): Promise<void> {
    const scope = await this.findScope(target, [], query.arrId);
    if (!scope) return;
    const files = await findExclusiveLibraryFiles(this.apiRequest, scope, query);
    if (files.length === 0) return;
    // Otherwise Sonarr and Radarr look for the missing files by themselves
    if (query.episodeIds) await unmonitorEpisodes(this.apiRequest, query.episodeIds);
    else await stopScopeMonitoring(this.apiRequest, scope);
    await this.deleteLibraryFiles(scope, files);
    await this.refreshJellyfin();
  }

  /** Stops what is downloading and deletes its files, including episodes that were already added. */
  async cancel(target: RemovalTarget, download: RunningDownload): Promise<void> {
    const scope = await this.findScope(target, download.seasons);
    if (!scope) {
      if (!this.hasOtherActiveDownloads(target)) await this.forgetRequest(target);
      return;
    }
    if (download.torrentHashes.length > 0) {
      await this.cancelTorrents(scope, target, download.torrentHashes);
      return;
    }
    await stopScopeMonitoring(this.apiRequest, scope);
    // A search that is still running can start a torrent after the removal
    await waitForArrCommands(this.apiRequest, scope.source, ({ name, body }) =>
      /Search$/.test(name) &&
      Boolean(
        scope.source === 'radarr'
          ? body?.movieIds?.includes(scope.media.id)
          : body?.seriesId === scope.media.id
      )
    );

    const torrents = await findScopeTorrents(this.apiRequest, this.qbit, scope);
    await removeQueueEntries(this.apiRequest, scope, torrents.queue, { blocklist: false });
    await this.qbit.deleteTorrents([...torrents.active], true);
    // Re-check for grabs that landed while the torrents were being removed
    const late = await findScopeTorrents(this.apiRequest, this.qbit, scope, [...torrents.active]);
    const lateOnly = [...late.active].filter((h) => !torrents.active.has(h));
    if (late.queue.length > 0) {
      await removeQueueEntries(this.apiRequest, scope, late.queue, { blocklist: false });
    }
    if (lateOnly.length > 0) await this.qbit.deleteTorrents(lateOnly, true);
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
    const queue = (await readArrQueue(this.apiRequest, scope.source)).filter((r) => hashes.has(hashOf(r)));
    if (scope.source === 'radarr') {
      await stopScopeMonitoring(this.apiRequest, scope);
    } else {
      const grabbed = (await readArrHistory(this.apiRequest, scope)).filter((r) => hashes.has(hashOf(r)));
      const ids = [...queue, ...grabbed].flatMap((r) => r.episodeId ?? []);
      if (ids.length > 0) await unmonitorEpisodes(this.apiRequest, [...new Set(ids)]);
      else await stopScopeMonitoring(this.apiRequest, scope);
    }
    await removeQueueEntries(this.apiRequest, scope, queue, { blocklist: false });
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
    await waitForArrCommands(this.apiRequest, scope.source, (c) => c.name === 'RefreshMonitoredDownloads');

    if (download.torrentHashes.length > 0) {
      const hashes = new Set(download.torrentHashes.map((h) => h.toLowerCase()));
      const queue = (await readArrQueue(this.apiRequest, scope.source)).filter((r) => hashes.has(hashOf(r)));
      await removeQueueEntries(this.apiRequest, scope, queue, { blocklist: true });
      await this.qbit.deleteTorrents([...hashes], true);
      return;
    }
    const torrents = await findScopeTorrents(this.apiRequest, this.qbit, scope);
    await removeQueueEntries(this.apiRequest, scope, torrents.queue, { blocklist: true });
    await this.qbit.deleteTorrents([...torrents.active], true);
  }

  /** What other episodes need stays: a file or a running torrent they share, and the series. */
  async deleteEpisodes(target: RemovalTarget, chosen: SeasonEpisodes[]): Promise<void> {
    const scope = await this.findScope(target, chosen.map((c) => c.season));
    if (!scope) throw new Error('This title was not found in Sonarr');

    const { wholeSeasons, chosenIds } = splitChosen(chosen, await listEpisodes(this.apiRequest, scope));
    const isWhole = chosen.every((c) => wholeSeasons.includes(c.season));
    if (wholeSeasons.length > 0) {
      await stopScopeMonitoring(this.apiRequest, { ...scope, seasons: wholeSeasons });
    }
    if (!isWhole) await unmonitorEpisodes(this.apiRequest, [...chosenIds]);
    await this.deleteChosenTorrents(scope, wholeSeasons, isWhole ? null : chosenIds);

    const exclusive = isWhole
      ? []
      : await findExclusiveLibraryFiles(this.apiRequest, scope, { episodeIds: [...chosenIds] });
    const exclusiveIds = new Set(exclusive.map((f) => f.id));
    const files = await listScopeLibraryFiles(this.apiRequest, scope);
    await this.deleteLibraryFiles(
      scope,
      files.filter((f) => wholeSeasons.includes(f.seasonNumber ?? -1) || exclusiveIds.has(f.id))
    );

    await this.dropTitleWhenEmpty(scope, target);
    await this.refreshJellyfin();
  }

  private async deleteChosenTorrents(
    scope: Scope,
    wholeSeasons: number[],
    chosenIds: Set<number> | null
  ): Promise<void> {
    const isChosen = (id: number | undefined) => id !== undefined && Boolean(chosenIds?.has(id));
    const torrents = await findScopeTorrents(this.apiRequest, this.qbit, {
      ...scope,
      ...(chosenIds ? { holds: isChosen } : {}),
    });
    const otherSeasons = (scope.media.seasons ?? [])
      .filter(
        (s) =>
          !wholeSeasons.includes(s.seasonNumber) &&
          (s.monitored || (s.statistics?.episodeFileCount ?? 0) > 0 || scope.seasons.includes(s.seasonNumber))
      )
      .map((s) => s.seasonNumber);
    const otherTorrents =
      otherSeasons.length > 0
        ? await findScopeTorrents(this.apiRequest, this.qbit, {
            ...scope,
            seasons: otherSeasons,
            holds: (id) => !isChosen(id),
          })
        : null;
    // A finished pack only holds copies by now, so it goes too
    const otherHashes = otherTorrents?.active ?? new Set<string>();
    const safeQueue = torrents.queue.filter((r) => !otherHashes.has(hashOf(r)));
    await removeQueueEntries(this.apiRequest, scope, safeQueue, { blocklist: false });
    await this.qbit.deleteTorrents([...torrents.all].filter((h) => !otherHashes.has(h)), true);
  }

  async deleteTitle(target: RemovalTarget): Promise<void> {
    const scope = await this.findScope(target, []);
    if (!scope) {
      const manager = isMovieFormat(target.format) ? 'Radarr' : 'Sonarr';
      throw new Error(`Nothing was deleted, because this title is not in ${manager}`);
    }
    const everySeason = (scope.media.seasons ?? []).map((s) => s.seasonNumber);
    const torrents = await findScopeTorrents(this.apiRequest, this.qbit, { ...scope, seasons: everySeason });
    const files = await listScopeLibraryFiles(this.apiRequest, scope);
    await this.qbit.deleteTorrents([...torrents.all], true);
    await deleteScopeMedia(this.apiRequest, scope);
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

  private async deleteImportedFiles(scope: Scope, hashes: Set<string>): Promise<void> {
    const imported = new Set(
      (await readArrHistory(this.apiRequest, scope))
        .filter((r) => r.eventType === 'downloadFolderImported' && hashes.has(hashOf(r)))
        .map((r) => Number(r.data?.fileId))
    );
    if (imported.size === 0) return;
    const files = await listScopeLibraryFiles(this.apiRequest, scope);
    await this.deleteLibraryFiles(scope, files.filter((f) => imported.has(f.id)));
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
    if (this.hasOtherActiveDownloads(target)) return;
    const files = await listScopeLibraryFiles(this.apiRequest, scope);
    if (files.length > 0 || (await isStillWanted(this.apiRequest, scope))) return;
    await deleteScopeMedia(this.apiRequest, scope);
    await this.forgetRequest(target);
  }

  private forgetRequest({ tmdbId, format }: RemovalTarget): Promise<void> {
    if (!tmdbId || tmdbId <= 0) return Promise.resolve();
    return this.seerr.deleteMediaRecordByTmdb(tmdbId, isMovieFormat(format) ? 'movie' : 'tv');
  }

  private async refreshJellyfin(): Promise<void> {
    const jellyfin = await this.findKey('jellyfin');
    if (!jellyfin) return;
    // The files are already gone. Jellyfin notices it with its next scan if this one fails.
    await this.jellyfin.refreshLibrary(jellyfin).catch(() => {});
  }

  private async findKey(service: ArrSource | 'jellyfin'): Promise<string> {
    return this.keyLoader.getKeys()[service] || (await this.keyLoader.ensureKeys())[service];
  }

  private async request<T = unknown>(
    source: ArrSource,
    path: string,
    opts: { method?: string; body?: unknown } = {}
  ): Promise<T> {
    const apiKey = await this.findKey(source);
    if (!apiKey) throw new Error(`${source === 'sonarr' ? 'Sonarr' : 'Radarr'} is not connected`);
    return arrRequest<T>(`${this.urls[source]}/api/v3/${path}`, apiKey, {
      ...opts,
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  }
}
