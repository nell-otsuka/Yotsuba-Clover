import { KeyedQueue } from '../../utils/keyedQueue.js';
import { sleep } from '../../utils/sleep.js';
import { ArrSource } from '../arrRequest.js';
import { QbitClient, QbitTorrentDto } from '../qbitClient.js';
import { ArrTitles } from './arrTitles.js';
import { hasAired } from './releaseReader.js';
import { WantedFile } from './torrentFiles.js';

const COMMAND_POLL_MS = 1000;
const MANUAL_IMPORT_TIMEOUT_MS = 5 * 60_000;
/** Copying a whole season to another disk can take a while. */
const IMPORT_TIMEOUT_MS = 60 * 60_000;

interface ManualImportItem {
  path: string;
  relativePath?: string;
  quality: unknown;
  languages: unknown;
  releaseGroup?: string;
}

interface DownloadClientRecord {
  enable: boolean;
  implementation: string;
  fields: { name: string; value?: unknown }[];
}

function normalizeSlashes(p: string): string {
  return p.replace(/\\/g, '/');
}

function trimTrailingSlash(p: string): string {
  const n = normalizeSlashes(p);
  if (n === '/' || /^[a-z]:\/$/i.test(n)) return n;
  return n.replace(/\/+$/, '');
}

function ensureTrailingSlash(p: string): string {
  const n = trimTrailingSlash(p);
  return n.endsWith('/') ? n : `${n}/`;
}

function parentFolder(filePath: string): string {
  const norm = trimTrailingSlash(filePath);
  const idx = norm.lastIndexOf('/');
  if (idx <= 0) return norm.startsWith('/') ? '/' : norm;
  if (idx === 2 && /^[a-z]:/i.test(norm)) return `${norm.slice(0, 3)}`;
  return norm.slice(0, idx);
}

/** Determines the directory to scan from qBittorrent's content_path (or save_path fallback). */
function resolveTorrentFolder(torrent: QbitTorrentDto, files: WantedFile[]): string {
  if (torrent.content_path) {
    const content = trimTrailingSlash(torrent.content_path);
    const contentLower = content.toLowerCase();
    const isSingleFilePath = files.some((f) => {
      const normalized = normalizeSlashes(f.path);
      const baseName = normalized.split('/').pop() ?? normalized;
      return (
        contentLower.endsWith(`/${normalized.toLowerCase()}`) ||
        (files.length === 1 && contentLower.endsWith(`/${baseName.toLowerCase()}`))
      );
    });
    return isSingleFilePath ? parentFolder(content) : content;
  }
  const saveRoot = trimTrailingSlash(torrent.save_path);
  const firstPath = normalizeSlashes(files[0].path);
  const slash = firstPath.indexOf('/');
  if (slash === -1) return saveRoot;
  return `${ensureTrailingSlash(saveRoot)}${firstPath.slice(0, slash)}`;
}

/** Lets Sonarr and Radarr move finished files into the library, each to its exact episode. */
export class LibraryImporter {
  private readonly updatingSeries = new KeyedQueue();

  constructor(
    private readonly titles: ArrTitles,
    private readonly qbit: QbitClient
  ) {}

  /** The torrent folder of Sonarr or Radarr, because both can surely open that one. */
  async findSaveFolder(source: ArrSource): Promise<string> {
    const client = await this.findTorrentClient(source);
    const field = source === 'sonarr' ? 'tvCategory' : 'movieCategory';
    const category = String(client?.fields.find((f) => f.name === field)?.value ?? '');
    const [categories, fallback] = await Promise.all([
      this.qbit.getCategories(),
      this.qbit.getDefaultSavePath(),
    ]);
    const own = categories[category]?.savePath;
    if (own?.startsWith('/') || /^[a-z]:/i.test(own ?? '')) return own;
    const folder = own || category;
    return folder ? `${ensureTrailingSlash(fallback)}${folder}` : fallback;
  }

  /** Answers the ids of the new files in the library. */
  async import(
    source: ArrSource,
    arrId: number,
    torrent: QbitTorrentDto,
    files: WantedFile[],
    opts: { replacing?: boolean; keepFiles?: boolean; signal?: AbortSignal } = {}
  ): Promise<number[]> {
    opts.signal?.throwIfAborted();
    const name = source === 'sonarr' ? 'Sonarr' : 'Radarr';
    const rawFolder = resolveTorrentFolder(torrent, files);
    const folder = await this.toArrPath(source, rawFolder);
    const items = await this.titles.request<ManualImportItem[]>(
      source,
      `manualimport?folder=${encodeURIComponent(folder)}&filterExistingFiles=false`,
      { signal: opts.signal, timeoutMs: MANUAL_IMPORT_TIMEOUT_MS }
    );
    const pending = files.flatMap((file) => {
      const normalized = normalizeSlashes(file.path);
      const item = items.find((i) => normalizeSlashes(i.path).endsWith(`/${normalized}`));
      return item ? [{ file, item }] : [];
    });
    const existingBefore = await this.listExistingFileIds(source, arrId, files, opts.signal);
    const completeBefore =
      pending.length < files.length && !opts.replacing
        ? await this.listCompleteFileIds(source, arrId, files, opts.signal)
        : [];
    if (pending.length === 0) {
      if (opts.replacing) {
        throw new Error(`${name} cannot find the replacement files in ${folder}`);
      }
      if (completeBefore.length === 0) {
        throw new Error(`${name} cannot find the downloaded files in ${folder}`);
      }
      return completeBefore;
    }
    if (pending.length < files.length && (completeBefore.length === 0 || opts.replacing)) {
      throw new Error(`${name} cannot find the downloaded files in ${folder}`);
    }

    const beforeIds = new Set(existingBefore);
    await this.run(
      source,
      {
        name: 'ManualImport',
        // Sonarr and Radarr make a hard link when both folders are on the same disk
        importMode: opts.keepFiles ? 'copy' : 'auto',
        files: pending.map(({ file, item }) => ({
          path: item.path,
          quality: item.quality,
          languages: item.languages,
          releaseGroup: item.releaseGroup,
          ...(source === 'sonarr'
            ? { seriesId: arrId, episodeIds: file.episodeIds }
            : { movieId: arrId }),
        })),
      },
      opts.signal
    );
    const afterIds = await this.listCompleteFileIds(source, arrId, files, opts.signal);
    const allNew = afterIds.every((id) => !beforeIds.has(id));
    if (afterIds.length === 0 || (opts.replacing && !allNew)) {
      throw new Error(`${name} could not add the files to the library. Its log shows the reason.`);
    }
    return afterIds;
  }

  /** Sonarr downloads the episodes of a running season by itself when they air. */
  followUpcoming(seriesId: number, season: number): Promise<boolean> {
    return this.updatingSeries.run(String(seriesId), async () => {
      const episodes = await this.titles.getEpisodes(seriesId);
      const seasonEpisodes = episodes.filter((e) => e.seasonNumber === season);
      const upcoming = seasonEpisodes.filter((e) => !hasAired(e));
      if (upcoming.length === 0) return false;
      const aired = seasonEpisodes.filter((e) => hasAired(e));

      const series = await this.titles.request<{
        monitored?: boolean;
        seasons: { seasonNumber: number; monitored?: boolean }[];
      }>('sonarr', `series/${seriesId}`);

      const needsSeriesUpdate =
        !series.monitored || !series.seasons.find((s) => s.seasonNumber === season)?.monitored;

      // Unmonitor already-aired episodes first so Sonarr does not grab them during a season update
      if (aired.length > 0) {
        await this.titles.request('sonarr', 'episode/monitor', {
          method: 'PUT',
          body: { episodeIds: aired.map((e) => e.id), monitored: false },
        });
      }

      if (needsSeriesUpdate) {
        await this.titles.request('sonarr', `series/${seriesId}`, {
          method: 'PUT',
          body: {
            ...series,
            monitored: true,
            seasons: series.seasons.map((s) =>
              s.seasonNumber === season ? { ...s, monitored: true } : s
            ),
          },
        });
        if (aired.length > 0) {
          await this.titles.request('sonarr', 'episode/monitor', {
            method: 'PUT',
            body: { episodeIds: aired.map((e) => e.id), monitored: false },
          });
        }
      }

      await this.titles.request('sonarr', 'episode/monitor', {
        method: 'PUT',
        body: { episodeIds: upcoming.map((e) => e.id), monitored: true },
      });
      return true;
    });
  }

  /** Returns all currently present file IDs among wanted episodes, even when some lack files. */
  private async listExistingFileIds(
    source: ArrSource,
    arrId: number,
    files: WantedFile[],
    signal?: AbortSignal
  ): Promise<number[]> {
    if (source === 'radarr') {
      const found = await this.titles.request<{ id: number }[]>('radarr', `moviefile?movieId=${arrId}`, {
        signal,
      });
      return found.map((f) => f.id);
    }
    const wanted = new Set(files.flatMap((f) => f.episodeIds));
    const episodes = (await this.titles.getEpisodes(arrId)).filter((e) => wanted.has(e.id));
    return [
      ...new Set(episodes.filter((e) => e.hasFile && e.episodeFileId > 0).map((e) => e.episodeFileId)),
    ];
  }

  /** Empty while one of them is missing. */
  private async listCompleteFileIds(
    source: ArrSource,
    arrId: number,
    files: WantedFile[],
    signal?: AbortSignal
  ): Promise<number[]> {
    if (source === 'radarr') {
      return this.listExistingFileIds(source, arrId, files, signal);
    }
    const wanted = new Set(files.flatMap((f) => f.episodeIds));
    const episodes = (await this.titles.getEpisodes(arrId)).filter((e) => wanted.has(e.id));
    return episodes.length > 0 && episodes.every((e) => e.hasFile && e.episodeFileId > 0)
      ? [...new Set(episodes.map((e) => e.episodeFileId))]
      : [];
  }

  private async run(source: ArrSource, body: unknown, signal?: AbortSignal): Promise<void> {
    signal?.throwIfAborted();
    const { id } = await this.titles.request<{ id: number }>(source, 'command', {
      method: 'POST',
      body,
      signal,
    });
    const deadline = Date.now() + IMPORT_TIMEOUT_MS;
    while (Date.now() < deadline) {
      signal?.throwIfAborted();
      const { status, message } = await this.titles.request<{ status: string; message?: string }>(
        source,
        `command/${id}`,
        { signal }
      );
      if (status === 'completed') return;
      if (status !== 'queued' && status !== 'started') throw new Error(message || 'The import failed');
      await sleep(COMMAND_POLL_MS, signal);
    }
    throw new Error('The import takes too long');
  }

  /** Sonarr and the torrent client can know the same folder under different names. */
  private async toArrPath(source: ArrSource, path: string): Promise<string> {
    const [client, mappings] = await Promise.all([
      this.findTorrentClient(source),
      this.titles.request<{ host: string; remotePath: string; localPath: string }[]>(
        source,
        'remotepathmapping'
      ),
    ]);
    const host = String(client?.fields.find((f) => f.name === 'host')?.value ?? '').toLowerCase();
    const full = ensureTrailingSlash(path);
    const mapping = mappings.find(
      (m) => m.host.toLowerCase() === host && full.startsWith(ensureTrailingSlash(m.remotePath))
    );
    if (!mapping) return trimTrailingSlash(path);
    const remote = ensureTrailingSlash(mapping.remotePath);
    const local = ensureTrailingSlash(mapping.localPath);
    return trimTrailingSlash(local + full.slice(remote.length));
  }

  private async findTorrentClient(source: ArrSource): Promise<DownloadClientRecord | undefined> {
    const clients = await this.titles.request<DownloadClientRecord[]>(source, 'downloadclient');
    return clients.find((c) => c.enable && c.implementation === 'QBittorrent');
  }
}
