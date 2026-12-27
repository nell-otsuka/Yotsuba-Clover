import type { DownloadRecord, DownloadStep, SubtitleState } from '../../store/downloadStore.js';
import { ArrSource, RefusedError } from '../arrRequest.js';
import type { QbitTorrentDto } from '../qbitClient.js';
import type { ArrTitles } from './arrTitles.js';
import type { DownloadManager, LivePart } from './downloadManager.js';
import { readGroup, readResolution, readSource } from './releaseName.js';
import type { Release } from './releaseReader.js';

const STUCK_MS = 30 * 60_000;
const MB = 1024 ** 2;
const GB = 1024 ** 3;
/** qBittorrent answers with this number when it cannot tell. */
const NO_ETA = 8_640_000;
const IMPORTED_EVENT = 3;
const RECENT_COUNT = 8;
const SERVICE_NAMES: Record<ArrSource, string> = { sonarr: 'Sonarr', radarr: 'Radarr' };

type MediaFormat = 'anime-series' | 'anime-movie' | 'movie' | 'tv';

type ReleaseSummary = Pick<Release, 'title' | 'resolution' | 'source' | 'group'> &
  Partial<Pick<Release, 'audio' | 'subtitles' | 'indexer'>>;

/** A download as the app shows it. Numbers that no service knows are left out. */
export interface DownloadView {
  id: string;
  /** Downloads that Sonarr or Radarr started by themselves can only be cancelled or replaced. */
  startedBy: 'app' | ArrSource;
  tmdbId: number;
  format: MediaFormat;
  title: string;
  poster: string;
  season: number | null;
  /** Other seasons that are checked together with this one. */
  alsoSeasons?: number[];
  step: DownloadStep;
  /** Only while there is no progress to show yet. */
  elapsedSeconds?: number;
  /** More about the step, for example "Finding seeders". */
  detail?: string;
  reason?: string;
  isStuck: boolean;
  release?: ReleaseSummary;
  /** More than one when every episode comes from its own torrent. */
  releaseCount: number;
  /** Wanted episodes that were in none of the releases. */
  missing?: number[];
  sizeGB?: number;
  progressPct?: number;
  speedMBs?: number;
  etaSeconds?: number;
  seeders?: number;
  episodes: { number: number; progressPct?: number }[];
  subtitles?: SubtitleState;
  replacing?: boolean;
  /** How many episodes of it are in the library. */
  installedCount?: number;
  isCancelling?: boolean;
  torrentHashes: string[];
}

export interface DownloadOverview {
  downloads: DownloadView[];
  speedMBs: number | null;
  freeGB: number | null;
  /** Services that do not answer, so that their part of the list is missing or old. */
  unreachable: string[];
}

export interface RecentImport {
  tmdbId: number;
  format: MediaFormat;
  title: string;
  season: number | null;
  episodes: number[];
  addedAt: string;
}

interface ArrMedia {
  tmdbId?: number;
  title: string;
  path?: string;
  images?: { coverType: string; remoteUrl?: string }[];
}

interface QueueRecord {
  id: number;
  title?: string;
  downloadId?: string;
  size?: number;
  sizeleft?: number;
  trackedDownloadState?: string;
  trackedDownloadStatus?: string;
  errorMessage?: string;
  statusMessages?: { title?: string; messages?: string[] }[];
  seasonNumber?: number;
  episode?: { episodeNumber: number };
  series?: ArrMedia;
  movie?: ArrMedia;
}

interface CommandRecord {
  id: number;
  name: string;
  status: string;
  queued?: string;
  body?: { seriesId?: number; seasonNumber?: number; movieIds?: number[]; episodeIds?: number[] };
}

interface HistoryRecord {
  date: string;
  episode?: { seasonNumber: number; episodeNumber: number };
  series?: ArrMedia;
  movie?: ArrMedia;
}

const OTHERS_TIMEOUT_MS = 5_000;

/** Puts downloads of this app and those of Sonarr and Radarr into one list. */
export class DownloadOverviewReader {
  /** The page asks every few seconds, so it shows what was there last when a service is slow. */
  private readonly lastOthers = new Map<ArrSource, DownloadView[]>();

  constructor(
    private readonly manager: DownloadManager,
    private readonly titles: ArrTitles
  ) {}

  async read(): Promise<DownloadOverview> {
    const unreachable: string[] = [];
    const others = await Promise.all(
      this.titles.sources.map((source) =>
        this.readOthers(source)
          .then((views) => {
            this.lastOthers.set(source, views);
            return views;
          })
          .catch(() => {
            unreachable.push(SERVICE_NAMES[source]);
            return this.lastOthers.get(source) ?? [];
          })
      )
    );
    if (!this.manager.isTorrentClientAnswering) unreachable.push('qBittorrent');
    const own = this.manager.list().map((r) => this.describeOwn(r));
    const torrents = this.manager.getTorrents();
    return {
      downloads: [...own, ...others.flat()],
      speedMBs: this.manager.isTorrentClientAnswering
        ? toMB(torrents.reduce((sum, t) => sum + t.dlspeed, 0))
        : null,
      freeGB: this.manager.freeGB(),
      unreachable,
    };
  }

  /** The latest additions to the library, one entry for each season or movie. */
  async readRecent(): Promise<RecentImport[]> {
    if (this.titles.sources.length === 0) return [];
    const lists = await Promise.allSettled(
      this.titles.sources.map(async (source) => {
        const include = source === 'sonarr' ? 'includeSeries=true&includeEpisode=true' : 'includeMovie=true';
        const { records = [] } = await this.titles.request<{ records?: HistoryRecord[] }>(
          source,
          `history?page=1&pageSize=200&sortKey=date&sortDirection=descending&eventType=${IMPORTED_EVENT}&${include}`
        );
        return groupImports(source, records);
      })
    );
    const [failed] = lists.flatMap((l) => (l.status === 'rejected' ? [l.reason] : []));
    if (lists.every((l) => l.status === 'rejected')) throw failed;
    return lists
      .flatMap((l) => (l.status === 'fulfilled' ? l.value : []))
      .sort((a, b) => Date.parse(b.addedAt) - Date.parse(a.addedAt))
      .slice(0, RECENT_COUNT);
  }

  private describeOwn(record: DownloadRecord): DownloadView {
    const live = record.parts.flatMap((p) => this.manager.getLivePart(p.hash) ?? []);
    const isActive = record.step === 'waiting' || record.step === 'downloading';
    const [first] = record.parts;
    const files = record.parts.flatMap((p) =>
      p.files.map((file) => ({
        file,
        progress: p.imported
          ? 1
          : this.manager.getLivePart(p.hash)?.files.find((f) => f.index === file.index)?.progress,
      }))
    );
    const totalBytes = files.reduce((sum, f) => sum + f.file.sizeBytes, 0);
    const doneBytes = files.reduce((sum, f) => sum + f.file.sizeBytes * (f.progress ?? 0), 0);
    const isStuck =
      isActive &&
      this.manager.isTorrentClientAnswering &&
      live.length > 0 &&
      live.every((l) => Date.now() - l.movedAt > STUCK_MS);
    const installed = record.parts.flatMap((p) => (p.imported ? p.files : []));

    return {
      id: record.id,
      startedBy: 'app',
      tmdbId: record.target.tmdbId,
      format: record.target.format as MediaFormat,
      title: record.target.title,
      poster: record.target.poster ?? '',
      season: record.season,
      alsoSeasons: record.alsoSeasons,
      step: record.step,
      elapsedSeconds:
        record.step === 'searching' || record.step === 'checking'
          ? secondsSince(record.startedAt)
          : undefined,
      detail: isActive ? describeTorrents(live.map((l) => l.torrent)) : undefined,
      reason: isStuck ? 'Nobody has shared this release for 30 minutes' : record.reason,
      isStuck,
      release: first?.release,
      releaseCount: record.parts.length,
      ...(record.missing?.length ? { missing: record.missing } : {}),
      sizeGB: totalBytes > 0 ? toGB(totalBytes) : undefined,
      progressPct:
        isActive && live.length > 0 && totalBytes > 0
          ? Math.floor((doneBytes / totalBytes) * 100)
          : undefined,
      ...(isActive ? measure(live) : {}),
      episodes:
        files.length > 0
          ? files
              .flatMap(({ file, progress }) =>
                file.episodes.map((number) => ({
                  number,
                  progressPct: progress === undefined ? undefined : Math.floor(progress * 100),
                }))
              )
              .sort((a, b) => a.number - b.number)
          : (record.episodes ?? []).map((number) => ({ number })),
      subtitles: record.subtitles,
      ...(record.replacing ? { replacing: true } : {}),
      ...(installed.length > 0
        ? { installedCount: new Set(installed.flatMap((f) => f.episodes)).size }
        : {}),
      ...(this.manager.isCancelling(record.id) ? { isCancelling: true } : {}),
      torrentHashes: record.parts.map((p) => p.hash),
    };
  }

  private async readOthers(source: ArrSource): Promise<DownloadView[]> {
    const include = source === 'sonarr' ? 'includeSeries=true&includeEpisode=true' : 'includeMovie=true';
    const [queue, commands] = await Promise.all([
      this.titles.request<{ records?: QueueRecord[] }>(source, `queue?pageSize=1000&${include}`, {
        timeoutMs: OTHERS_TIMEOUT_MS,
      }),
      this.titles.request<CommandRecord[]>(source, 'command', { timeoutMs: OTHERS_TIMEOUT_MS }),
    ]);
    const own = this.manager.ownHashes();
    const groups = new Map<string, QueueRecord[]>();
    for (const entry of queue.records ?? []) {
      const hash = entry.downloadId?.toLowerCase();
      if (hash && own.has(hash)) continue;
      const key = `${hash ?? entry.id}-${entry.seasonNumber ?? ''}`;
      groups.set(key, [...(groups.get(key) ?? []), entry]);
    }
    const downloading = [...groups].flatMap(([key, entries]) => {
      const view = this.describeQueued(source, key, entries);
      return view ? [view] : [];
    });
    const searching = await Promise.all(
      commands
        .filter((c) => c.status === 'started' && /^(?:Season|Movies|Episode)Search$/.test(c.name))
        .map((c) => this.describeSearch(source, c))
    );
    return [...downloading, ...searching.flatMap((view) => view ?? [])];
  }

  private describeQueued(source: ArrSource, key: string, entries: QueueRecord[]): DownloadView | null {
    const [entry] = entries;
    const media = entry.series ?? entry.movie;
    if (!media?.tmdbId || media.tmdbId <= 0) return null;
    const hash = entry.downloadId?.toLowerCase();
    const torrent = this.manager.getTorrents().find((t) => t.hash.toLowerCase() === hash);
    const state = entry.trackedDownloadState ?? '';
    const isBlocked = state === 'importBlocked' || state === 'importFailed' || state === 'failed';
    const arrHasData = entries.some(
      (e) => e.size !== undefined && e.size > 0 && e.sizeleft !== undefined && e.sizeleft < e.size
    );
    const hasData = torrent ? torrent.dlspeed > 0 || torrent.progress > 0 : arrHasData;
    const sizeBytes = torrent?.size || entry.size;
    const name = entry.title ?? '';
    return {
      ...describeMedia(source, media),
      id: `${source}-${key}`,
      startedBy: source,
      season: entry.seasonNumber ?? null,
      step: isBlocked
        ? 'failed'
        : state.startsWith('import')
          ? 'importing'
          : hasData
            ? 'downloading'
            : 'waiting',
      detail: torrent && describeTorrents([torrent]),
      reason: isBlocked
        ? (entry.errorMessage ?? entry.statusMessages?.flatMap((m) => m.messages ?? [])[0])
        : undefined,
      isStuck: false,
      release: name
        ? { title: name, resolution: readResolution(name), source: readSource(name), group: readGroup(name) }
        : undefined,
      releaseCount: 1,
      sizeGB: sizeBytes ? toGB(sizeBytes) : undefined,
      progressPct: torrent
        ? Math.floor(torrent.progress * 100)
        : entry.size && entry.size > 0
          ? Math.floor((1 - (entry.sizeleft ?? 0) / entry.size) * 100)
          : undefined,
      ...(torrent ? measure([{ torrent }]) : {}),
      episodes: entries
        .flatMap((e) => (e.episode ? [{ number: e.episode.episodeNumber }] : []))
        .sort((a, b) => a.number - b.number),
      torrentHashes: hash ? [hash] : [],
    };
  }

  private async describeSearch(
    source: ArrSource,
    { id, body, queued }: CommandRecord
  ): Promise<DownloadView | null> {
    const fetchOptional = async <T>(path: string): Promise<T | undefined> => {
      try {
        return await this.titles.request<T>(source, path);
      } catch (err) {
        if (err instanceof RefusedError && err.status === 404) return undefined;
        throw err;
      }
    };
    const arrId = source === 'sonarr' ? body?.seriesId : body?.movieIds?.[0];
    const episode = body?.episodeIds?.length
      ? await fetchOptional<{ seasonNumber: number; episodeNumber: number; series?: ArrMedia }>(
          `episode/${body.episodeIds[0]}`
        )
      : undefined;
    const media =
      episode?.series ??
      (arrId
        ? await fetchOptional<ArrMedia>(`${source === 'sonarr' ? 'series' : 'movie'}/${arrId}`)
        : undefined);
    if (!media?.tmdbId || media.tmdbId <= 0) return null;
    return {
      ...describeMedia(source, media),
      id: `${source}-search-${id}`,
      startedBy: source,
      season: body?.seasonNumber ?? episode?.seasonNumber ?? null,
      step: 'searching',
      elapsedSeconds: queued ? secondsSince(Date.parse(queued)) : undefined,
      isStuck: false,
      releaseCount: 0,
      episodes: episode ? [{ number: episode.episodeNumber }] : [],
      torrentHashes: [],
    };
  }
}

function describeMedia(source: ArrSource, media: ArrMedia | undefined) {
  return {
    tmdbId: media?.tmdbId ?? 0,
    format: formatOf(source, media),
    title: media?.title ?? 'Unknown title',
    poster: media?.images?.find((i) => i.coverType === 'poster')?.remoteUrl ?? '',
  };
}

function formatOf(source: ArrSource, media: ArrMedia | undefined): MediaFormat {
  const isAnime = /anime/i.test(media?.path ?? '');
  if (source === 'radarr') return isAnime ? 'anime-movie' : 'movie';
  return isAnime ? 'anime-series' : 'tv';
}

/** Speed, time and seeders of everything together. */
function measure(parts: Pick<LivePart, 'torrent'>[]) {
  const torrents = parts.map((p) => p.torrent).filter((t) => t.progress < 1);
  if (torrents.length === 0) return {};
  const speed = torrents.reduce((sum, t) => sum + t.dlspeed, 0);
  const left = torrents.reduce((sum, t) => sum + t.amount_left, 0);
  const [only] = torrents;
  const eta = torrents.length === 1 && only.eta < NO_ETA ? only.eta : speed > 0 ? left / speed : undefined;
  return {
    speedMBs: toMB(speed),
    etaSeconds: speed > 0 && eta ? Math.round(eta) : undefined,
    seeders: torrents.reduce((sum, t) => sum + t.num_seeds, 0),
  };
}

function describeTorrents(torrents: QbitTorrentDto[]): string | undefined {
  const states = torrents.filter((t) => t.progress < 1).map((t) => t.state);
  if (states.length === 0 || torrents.some((t) => t.dlspeed > 0)) return undefined;
  if (states.every((s) => /^(?:stopped|paused)/.test(s))) return 'Paused in qBittorrent';
  if (states.every((s) => /^queued/.test(s))) return 'Waiting for other downloads';
  if (states.some((s) => /^checking/.test(s))) return 'Checking the files';
  return 'Finding seeders';
}

function groupImports(source: ArrSource, records: HistoryRecord[]): RecentImport[] {
  const groups = new Map<string, RecentImport>();
  for (const { date, episode, series, movie } of records) {
    const media = series ?? movie;
    if (!media?.tmdbId) continue;
    const season = episode?.seasonNumber ?? null;
    const key = `${media.tmdbId}-${season}`;
    const group = groups.get(key) ?? {
      tmdbId: media.tmdbId,
      format: formatOf(source, media),
      title: media.title,
      season,
      episodes: [],
      addedAt: date,
    };
    if (episode && !group.episodes.includes(episode.episodeNumber)) {
      group.episodes.push(episode.episodeNumber);
    }
    groups.set(key, group);
  }
  return [...groups.values()].map((g) => ({ ...g, episodes: g.episodes.sort((a, b) => a - b) }));
}

function secondsSince(time: number): number {
  return Math.max(0, Math.round((Date.now() - time) / 1000));
}

function toMB(bytes: number): number {
  return Number((bytes / MB).toFixed(4));
}

function toGB(bytes: number): number {
  return Number((bytes / GB).toFixed(2));
}
