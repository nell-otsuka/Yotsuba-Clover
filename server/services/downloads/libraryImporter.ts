import { sleep } from '../../utils/sleep.js';
import { ArrSource } from '../arrRequest.js';
import { QbitClient, QbitTorrentDto } from '../qbitClient.js';
import { ArrTitles } from './arrTitles.js';
import { hasAired } from './releaseReader.js';
import { WantedFile } from './torrentFiles.js';

const COMMAND_POLL_MS = 1000;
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

/** Lets Sonarr and Radarr move finished files into the library, each to its exact episode. */
export class LibraryImporter {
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
    return folder ? `${fallback.replace(/[\\/]$/, '')}/${folder}` : fallback;
  }

  /** Answers the ids of the new files in the library. */
  async import(
    source: ArrSource,
    arrId: number,
    torrent: QbitTorrentDto,
    files: WantedFile[]
  ): Promise<number[]> {
    const name = source === 'sonarr' ? 'Sonarr' : 'Radarr';
    const root = await this.toArrPath(source, torrent.save_path);
    const folder = `${root.replace(/[\\/]$/, '')}/${files[0].path.split('/')[0]}`;
    const items = await this.titles.request<ManualImportItem[]>(
      source,
      `manualimport?folder=${encodeURIComponent(folder)}&filterExistingFiles=false`,
      { signal: AbortSignal.timeout(5 * 60_000) }
    );
    const pending = files.flatMap((file) => {
      const item = items.find((i) => i.path.replace(/\\/g, '/').endsWith(`/${file.path}`));
      return item ? [{ file, item }] : [];
    });
    const inLibrary = await this.listFileIds(source, arrId, files);
    if (pending.length < files.length && inLibrary.length === 0) {
      throw new Error(`${name} cannot find the downloaded files in ${folder}`);
    }
    if (pending.length === 0) return inLibrary;

    await this.run(source, {
      name: 'ManualImport',
      importMode: 'move',
      files: pending.map(({ file, item }) => ({
        path: item.path,
        quality: item.quality,
        languages: item.languages,
        releaseGroup: item.releaseGroup,
        ...(source === 'sonarr'
          ? { seriesId: arrId, episodeIds: file.episodeIds }
          : { movieId: arrId }),
      })),
    });
    if (!(await this.wasMoved(source, folder, files))) {
      throw new Error(`${name} could not add the files to the library. Its log shows the reason.`);
    }
    return this.listFileIds(source, arrId, files);
  }

  /** Sonarr downloads the episodes of a running season by itself when they air. */
  async followUpcoming(seriesId: number, season: number): Promise<boolean> {
    const isUpcoming = (await this.titles.getEpisodes(seriesId)).some(
      (e) => e.seasonNumber === season && !hasAired(e)
    );
    if (!isUpcoming) return false;

    const series = await this.titles.request<{ seasons: { seasonNumber: number }[] }>(
      'sonarr',
      `series/${seriesId}`
    );
    await this.titles.request('sonarr', `series/${seriesId}`, {
      method: 'PUT',
      body: {
        ...series,
        monitored: true,
        seasons: series.seasons.map((s) => (s.seasonNumber === season ? { ...s, monitored: true } : s)),
      },
    });
    // Sonarr now follows the whole season, but what already aired was chosen here
    const aired = (await this.titles.getEpisodes(seriesId)).filter(
      (e) => e.seasonNumber === season && hasAired(e)
    );
    if (aired.length > 0) {
      await this.titles.request('sonarr', 'episode/monitor', {
        method: 'PUT',
        body: { episodeIds: aired.map((e) => e.id), monitored: false },
      });
    }
    return true;
  }

  /** Empty while one of them is missing. */
  private async listFileIds(
    source: ArrSource,
    arrId: number,
    files: WantedFile[]
  ): Promise<number[]> {
    if (source === 'radarr') {
      const found = await this.titles.request<{ id: number }[]>('radarr', `moviefile?movieId=${arrId}`);
      return found.map((f) => f.id);
    }
    const wanted = new Set(files.flatMap((f) => f.episodeIds));
    const episodes = (await this.titles.getEpisodes(arrId)).filter((e) => wanted.has(e.id));
    return episodes.every((e) => e.hasFile) ? [...new Set(episodes.map((e) => e.episodeFileId))] : [];
  }

  private async wasMoved(source: ArrSource, folder: string, files: WantedFile[]): Promise<boolean> {
    const left = await this.titles.request<ManualImportItem[]>(
      source,
      `manualimport?folder=${encodeURIComponent(folder)}&filterExistingFiles=false`,
      { signal: AbortSignal.timeout(5 * 60_000) }
    );
    return !files.some((f) => left.some((i) => i.path.replace(/\\/g, '/').endsWith(`/${f.path}`)));
  }

  private async run(source: ArrSource, body: unknown): Promise<void> {
    const { id } = await this.titles.request<{ id: number }>(source, 'command', {
      method: 'POST',
      body,
    });
    const deadline = Date.now() + IMPORT_TIMEOUT_MS;
    while (Date.now() < deadline) {
      const { status, message } = await this.titles.request<{ status: string; message?: string }>(
        source,
        `command/${id}`
      );
      if (status === 'completed') return;
      if (status !== 'queued' && status !== 'started') throw new Error(message || 'The import failed');
      await sleep(COMMAND_POLL_MS);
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
    const host = client?.fields.find((f) => f.name === 'host')?.value;
    const full = `${path.replace(/[\\/]$/, '')}/`;
    const mapping = mappings.find((m) => m.host === host && full.startsWith(m.remotePath));
    return mapping ? mapping.localPath + full.slice(mapping.remotePath.length) : path;
  }

  private async findTorrentClient(source: ArrSource): Promise<DownloadClientRecord | undefined> {
    const clients = await this.titles.request<DownloadClientRecord[]>(source, 'downloadclient');
    return clients.find((c) => c.enable && c.implementation === 'QBittorrent');
  }
}
