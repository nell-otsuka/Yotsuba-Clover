import type { DownloadRecord, DownloadStep, SubtitleState } from '../../store/downloadStore.js';
import { toGB } from '../../utils/bytes.js';
import type { ArrSource } from '../arrRequest.js';
import type { JoinedSeasons } from '../joinedSeasons.js';
import type { QbitTorrentDto } from '../qbitClient.js';
import type { DownloadManager, LivePart } from './downloadManager.js';
import { readGroup, readResolution, readSource } from './releaseName.js';
import type { Release } from './releaseReader.js';

const STUCK_MS = 30 * 60_000;
const MB = 1024 ** 2;
/** qBittorrent answers with this number when it cannot tell. */
const NO_ETA = 8_640_000;

export type MediaFormat = 'anime-series' | 'anime-movie' | 'movie' | 'tv';

type ReleaseSummary = Pick<Release, 'title' | 'resolution' | 'source' | 'group'> &
  Partial<Pick<Release, 'audio' | 'subtitles' | 'indexer'>>;

/** A download as the app shows it. Numbers that no service knows are left out. */
export interface DownloadView {
  id: string;
  /** Downloads that Sonarr or Radarr started by themselves can only be cancelled or replaced. */
  startedBy: 'app' | ArrSource;
  tmdbId: number;
  /** The AniList entry it was started for. */
  entryId?: number;
  format: MediaFormat;
  title: string;
  poster: string;
  season: number | null;
  /** Other seasons that are checked together with this one. */
  alsoSeasons?: number[];
  /** Running AniList numbers when the server is in AniList mode. */
  joined?: JoinedSeasons;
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

export interface RecentImport {
  tmdbId: number;
  format: MediaFormat;
  title: string;
  season: number | null;
  episodes: number[];
  addedAt: string;
}

export interface ArrMedia {
  tmdbId?: number;
  title: string;
  path?: string;
  images?: { coverType: string; remoteUrl?: string }[];
}

export interface QueueRecord {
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

export interface HistoryRecord {
  date: string;
  episode?: { seasonNumber: number; episodeNumber: number };
  series?: ArrMedia;
  movie?: ArrMedia;
}

function buildOwnMetrics(
  record: DownloadRecord,
  manager: DownloadManager,
  live: LivePart[],
  files: { file: { sizeBytes: number }; progress: number | undefined }[]
) {
  const isActive = record.step === 'waiting' || record.step === 'downloading';
  const totalBytes = files.reduce((sum, f) => sum + f.file.sizeBytes, 0);
  const doneBytes = files.reduce((sum, f) => sum + f.file.sizeBytes * (f.progress ?? 0), 0);
  const isStuck =
    isActive &&
    manager.isTorrentClientAnswering &&
    live.length > 0 &&
    live.every((l) => Date.now() - l.movedAt > STUCK_MS);
  const progressPct =
    isActive && live.length > 0 && totalBytes > 0 ? Math.floor((doneBytes / totalBytes) * 100) : undefined;
  const elapsedSeconds =
    record.step === 'searching' || record.step === 'checking' ? secondsSince(record.startedAt) : undefined;
  return {
    isStuck,
    elapsedSeconds,
    detail: isActive ? describeTorrents(live.map((l) => l.torrent)) : undefined,
    reason: isStuck ? 'Nobody has shared this release for 30 minutes' : record.reason,
    sizeGB: totalBytes > 0 ? toGB(totalBytes) : undefined,
    progressPct,
    ...(isActive ? measure(live) : {}),
  };
}

function buildOwnFlags(record: DownloadRecord, manager: DownloadManager): Partial<DownloadView> {
  const installed = record.parts.flatMap((p) => (p.imported ? p.files : []));
  return {
    ...(record.missing?.length ? { missing: record.missing } : {}),
    ...(record.replacing ? { replacing: true } : {}),
    ...(installed.length > 0
      ? { installedCount: new Set(installed.flatMap((f) => f.episodes)).size }
      : {}),
    ...(manager.isCancelling(record.id) ? { isCancelling: true } : {}),
  };
}

export function buildOwnDownloadView(record: DownloadRecord, manager: DownloadManager): DownloadView {
  const live = record.parts.flatMap((p) => manager.getLivePart(p.hash) ?? []);
  const files = collectOwnFiles(record, manager);
  const metrics = buildOwnMetrics(record, manager, live, files);
  return {
    id: record.id,
    startedBy: 'app',
    tmdbId: record.target.tmdbId,
    entryId: record.target.entryId,
    format: record.target.format as MediaFormat,
    title: record.target.title,
    poster: record.target.poster ?? '',
    season: record.season,
    alsoSeasons: record.alsoSeasons,
    step: record.step,
    ...metrics,
    release: record.parts[0]?.release,
    releaseCount: record.parts.length,
    episodes: buildOwnEpisodes(files, record.episodes),
    subtitles: record.subtitles,
    ...buildOwnFlags(record, manager),
    torrentHashes: record.parts.map((p) => p.hash),
  };
}

function collectOwnFiles(record: DownloadRecord, manager: DownloadManager) {
  return record.parts.flatMap((p) =>
    p.files.map((file) => ({
      file,
      progress: p.imported
        ? 1
        : manager.getLivePart(p.hash)?.files.find((f) => f.index === file.index)?.progress,
    }))
  );
}

function buildOwnEpisodes(
  files: { file: { episodes: number[] }; progress: number | undefined }[],
  fallback: number[] | null
) {
  if (files.length === 0) return (fallback ?? []).map((number) => ({ number }));
  return files
    .flatMap(({ file, progress }) =>
      file.episodes.map((number) => ({
        number,
        progressPct: progress === undefined ? undefined : Math.floor(progress * 100),
      }))
    )
    .sort((a, b) => a.number - b.number);
}

function buildQueuedDetails(
  entry: QueueRecord,
  entries: QueueRecord[],
  torrent: QbitTorrentDto | undefined
) {
  const state = entry.trackedDownloadState ?? '';
  const isBlocked = state === 'importBlocked' || state === 'importFailed' || state === 'failed';
  const sizeBytes = torrent?.size || entry.size;
  const releaseName = entry.title ?? '';
  return {
    step: resolveQueuedStep(isBlocked, state, entries, torrent),
    detail: torrent && describeTorrents([torrent]),
    reason: isBlocked ? resolveQueuedReason(entry) : undefined,
    release: releaseName ? buildReleaseSummary(releaseName) : undefined,
    sizeGB: sizeBytes ? toGB(sizeBytes) : undefined,
    progressPct: resolveQueuedProgress(entry, torrent),
    ...(torrent ? measure([{ torrent }]) : {}),
  };
}

export function buildQueuedDownloadView(
  source: ArrSource,
  key: string,
  entries: QueueRecord[],
  torrents: QbitTorrentDto[]
): DownloadView | null {
  const [entry] = entries;
  const media = entry.series ?? entry.movie;
  if (!media?.tmdbId || media.tmdbId <= 0) return null;
  const hash = entry.downloadId?.toLowerCase();
  const torrent = torrents.find((t) => t.hash.toLowerCase() === hash);
  return {
    ...describeMedia(source, media),
    id: `${source}-${key}`,
    startedBy: source,
    season: entry.seasonNumber ?? null,
    ...buildQueuedDetails(entry, entries, torrent),
    isStuck: false,
    releaseCount: 1,
    episodes: entries
      .flatMap((e) => (e.episode ? [{ number: e.episode.episodeNumber }] : []))
      .sort((a, b) => a.number - b.number),
    torrentHashes: hash ? [hash] : [],
  };
}

function resolveQueuedStep(
  isBlocked: boolean,
  state: string,
  entries: QueueRecord[],
  torrent: QbitTorrentDto | undefined
): DownloadStep {
  if (isBlocked) return 'failed';
  if (state.startsWith('import')) return 'importing';
  const arrHasData = entries.some(
    (e) => e.size !== undefined && e.size > 0 && e.sizeleft !== undefined && e.sizeleft < e.size
  );
  const hasData = torrent ? torrent.dlspeed > 0 || torrent.progress > 0 : arrHasData;
  return hasData ? 'downloading' : 'waiting';
}

function resolveQueuedReason(entry: QueueRecord): string | undefined {
  return entry.errorMessage ?? entry.statusMessages?.flatMap((m) => m.messages ?? [])[0];
}

function buildReleaseSummary(title: string): ReleaseSummary {
  return { title, resolution: readResolution(title), source: readSource(title), group: readGroup(title) };
}

function resolveQueuedProgress(entry: QueueRecord, torrent: QbitTorrentDto | undefined): number | undefined {
  if (torrent) return Math.floor(torrent.progress * 100);
  if (entry.size && entry.size > 0) return Math.floor((1 - (entry.sizeleft ?? 0) / entry.size) * 100);
  return undefined;
}

export function describeMedia(source: ArrSource, media: ArrMedia | undefined) {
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

/** Everyone who shares it, the way the sites count. A tracker that does not answer says less than the connections. */
const countSeeders = ({ num_seeds, num_complete }: QbitTorrentDto) => Math.max(num_seeds, num_complete);

/** Speed and time of everything together, and the seeders of the one with the fewest, like in Pick Release. */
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
    seeders: Math.min(...torrents.map(countSeeders)),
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

export function groupImports(source: ArrSource, records: HistoryRecord[]): RecentImport[] {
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

export function secondsSince(time: number): number {
  return Math.max(0, Math.round((Date.now() - time) / 1000));
}

export function toMB(bytes: number): number {
  return Number((bytes / MB).toFixed(4));
}
