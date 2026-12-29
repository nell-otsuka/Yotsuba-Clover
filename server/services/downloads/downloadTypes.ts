import type {
  DownloadPart,
  DownloadRecord,
  DownloadStep,
  DownloadStore,
  SavedReleaseRef,
} from '../../store/downloadStore.js';
import { GB } from '../../utils/bytes.js';
import type { DiskSpace } from '../../utils/diskSpace.js';
import type { KeyedQueue } from '../../utils/keyedQueue.js';
import { isMovieFormat } from '../arrRequest.js';
import type { DownloadRemover } from '../downloadRemover.js';
import type { ImportedMediaQuery, MovieMediaSnapshot } from '../jellyfinClient.js';
import type { KeptTitle } from '../keptTitle.js';
import type { QbitClient, QbitFileDto, QbitTorrentDto } from '../qbitClient.js';
import type { ArrTitles, DownloadTarget } from './arrTitles.js';
import type { LibraryImporter } from './libraryImporter.js';
import type { IndexerResult } from './prowlarrClient.js';
import type { RankedRelease } from './releaseRanking.js';
import type { Release } from './releaseReader.js';
import type { ReleaseSearch, SearchState } from './releaseSearch.js';
import type { SubtitleFollower } from './subtitleFollower.js';
import type { FileMatch } from './torrentFiles.js';
import type { TorrentInspector } from './torrentInspector.js';

export const WATCH_MS = 3000;
export const TEMPORARY_SERIES_MS = 10 * 60_000;
export const READY_SHOWN_MS = 10 * 60_000;
export const RESULT_SHOWN_MS = 14 * 24 * 60 * 60_000;
/** The files of a release never change, but nobody asks for them again later. */
export const CONTENTS_KEPT_MS = 30 * 60_000;

export const NOT_LISTED = 'This release is no longer listed. Open Pick Release again.';
export const RUNNING_STEPS: DownloadStep[] = ['searching', 'checking', 'waiting', 'downloading', 'importing'];
export const BROKEN_STATES = ['error', 'missingFiles'];
/** Nobody sends anything. Everything else is waiting for something else. */
export const STALLED_STATES = ['stalledDL', 'metaDL', 'forcedMetaDL'];
/** The files are complete, but not in their final place yet. */
const UNSETTLED_STATE = /^(?:moving|checking|allocating)/i;

export class AlreadyRunningError extends Error {}
export class DownloadNotFoundError extends Error {}
export class ReleaseNotFoundError extends Error {}

/** Null stands for every episode of the season. */
export function sharesEpisodes(a: number[] | null, b: number[] | null): boolean {
  return a === null || b === null || a.some((n) => b.includes(n));
}

export interface LivePart {
  torrent: QbitTorrentDto;
  files: QbitFileDto[];
  /** When the last data arrived. */
  movedAt: number;
}

/** What the Pick Release window shows. */
export type RankedSearch = Omit<SearchState, 'releases'> & {
  /** Best first. */
  releases: RankedRelease[];
  needsSubtitles: boolean;
};

/** What a release holds of one season. */
export interface ReleaseContents {
  /** One for each file, which can hold more than one episode. */
  files: { episodes: number[]; sizeGB: number }[];
  /** Videos that are no known episode. */
  unknown: { name: string; sizeGB: number }[];
}

export interface StartOptions {
  /** Something of it is installed, and goes. */
  replacing?: boolean;
  /** What is downloading of it goes. Without it, nothing starts. */
  replace?: boolean;
  /** Downloads of Sonarr and Radarr that go as well. */
  endsOthers?: { seasons: number[]; torrentHashes: string[] }[];
  /** Stays in the library when a cancel leaves nothing of a replaced title. */
  kept?: KeptTitle;
}

export interface PickedRelease {
  release: Release;
  result: IndexerResult;
}

export type SeasonMatch = FileMatch & { season: number | null };

/** One part for each season of the download. */
export type Inspection = { parts: DownloadPart[] } | { refusal: string };

export interface TaskEntry {
  controller: AbortController;
  done: Promise<void>;
}

export interface DownloadManagerDeps {
  store: DownloadStore;
  titles: ArrTitles;
  search: ReleaseSearch;
  inspector: TorrentInspector;
  importer: LibraryImporter;
  remover: DownloadRemover;
  qbit: QbitClient;
  /** Null while Bazarr is not used, so nobody looks for subtitles. */
  getSubtitles: () => SubtitleFollower | null;
  /** Null when nobody knows how much is free. */
  readSpace: () => DiskSpace | null;
  /** The resolution the Best release must have. */
  getQuality: () => number;
  /** Finished torrents stay in qBittorrent until its own limits remove them. */
  keepsSeeding: () => boolean;
  getMinSeeders: () => Promise<number>;
  refreshLibrary: () => Promise<void>;
  /** Waits for Jellyfin to index imported files so the title is truly playable when marked ready. */
  waitForLibrary?: (query: ImportedMediaQuery, signal: AbortSignal) => Promise<void>;
  /** Captures the pre-import movie ID/path/size so replacement waits do not short-circuit on the old item. */
  getMovieSnapshot?: (tmdbId: number) => Promise<MovieMediaSnapshot | null>;
  /** Looks up Jellyfin item IDs of files that are about to be deleted. */
  getReplacedItemIds?: (query: {
    tmdbId: number;
    mediaType: 'movie' | 'tv';
    season: number | null;
    episodes: number[];
  }) => Promise<string[]>;
  /** Runs once those files are gone. */
  onItemsReplaced?: (itemIds: string[]) => void;
}

/** What all steps of a download share. */
export interface DownloadContext {
  deps: DownloadManagerDeps;
  live: Map<string, LivePart>;
  tasks: Map<string, TaskEntry>;
  /** Records that are being removed. Nothing else may touch them. */
  cancellingIds: Set<string>;
  /** Records that another download is taking episodes out of. */
  replacingIds: Set<string>;
  /** Seasons of one series can be in the same torrent, so they open it one after another. */
  opening: KeyedQueue;
  importing: KeyedQueue;
  contents: Map<string, { at: number; found: ReleaseContents }>;
  torrents: QbitTorrentDto[];
  /** False while qBittorrent does not answer and the numbers are old. */
  isTorrentClientAnswering: boolean;
  activeInspections: number;
  list: () => DownloadRecord[];
  drop: (record: DownloadRecord) => void;
  setStep: (record: DownloadRecord, step: DownloadStep, reason?: string) => void;
  /** Runs work for a record, and ends what was running for it. */
  perform: (record: DownloadRecord, work: (signal: AbortSignal) => Promise<void>) => void;
}

export function isComplete({ progress, state }: QbitTorrentDto): boolean {
  return progress === 1 && !UNSETTLED_STATE.test(state);
}

export function uniqueNumbers(numbers: number[]): number[] {
  return [...new Set(numbers)].sort((a, b) => a - b);
}

export function wantedOf({ picks }: DownloadRecord): number[] {
  return uniqueNumbers(picks.flatMap((p) => p.episodes ?? []));
}

export function episodeIdsOf(parts: DownloadPart[]): number[] {
  return uniqueNumbers(parts.flatMap((p) => p.files.flatMap((f) => f.episodeIds)));
}

export function listFileEpisodes(parts: DownloadPart[]): number[] {
  return uniqueNumbers(parts.flatMap((p) => p.files.flatMap((f) => f.episodes)));
}

export function isSameTitle(
  a: Pick<DownloadTarget, 'tmdbId' | 'format'>,
  b: Pick<DownloadTarget, 'tmdbId' | 'format'>
): boolean {
  return a.tmdbId === b.tmdbId && isMovieFormat(a.format) === isMovieFormat(b.format);
}

export function partIndexes(part: DownloadPart): number[] {
  return [...part.files.map((f) => f.index), ...(part.subtitleIndexes ?? [])];
}

export function toSavedReleaseRef(
  release: Pick<SavedReleaseRef, 'id' | 'title' | 'indexer' | 'sizeGB' | 'seasons' | 'episodes' | 'confirmed'>,
  result: IndexerResult | undefined
): SavedReleaseRef {
  const magnet = result?.magnetUrl?.startsWith('magnet:')
    ? result.magnetUrl
    : result?.guid?.startsWith('magnet:')
      ? result.guid
      : undefined;
  return {
    id: release.id,
    title: release.title,
    indexer: release.indexer,
    sizeGB: release.sizeGB,
    seasons: release.seasons,
    episodes: release.episodes,
    confirmed: release.confirmed,
    ...(result?.infoHash ? { infoHash: result.infoHash } : {}),
    ...(magnet ? { magnetUrl: magnet } : {}),
  };
}

export function toRelease(ref: SavedReleaseRef): Release {
  const { id, title, indexer, sizeGB, seasons, episodes, confirmed } = ref;
  return {
    ...{ id, title, indexer, sizeGB, seasons, episodes, confirmed },
    seeders: 0,
    uploadedAt: null,
    resolution: null,
    source: null,
    group: null,
    audio: 'unknown',
    subtitles: 'unknown',
    burnedIn: false,
  };
}

export function toFallbackResult(ref: SavedReleaseRef): IndexerResult | undefined {
  const validHash = ref.infoHash && /^[0-9a-f]{40}$/i.test(ref.infoHash) ? ref.infoHash.toLowerCase() : undefined;
  const magnetUrl = ref.magnetUrl?.startsWith('magnet:')
    ? ref.magnetUrl
    : validHash
      ? `magnet:?xt=urn:btih:${validHash}`
      : undefined;
  if (!magnetUrl) return undefined;
  return {
    title: ref.title,
    indexer: ref.indexer,
    size: Math.round(ref.sizeGB * GB),
    seeders: 0,
    infoHash: validHash,
    guid: magnetUrl,
    magnetUrl,
    categories: [],
  };
}

export function bytesOf(files: { sizeBytes: number }[]): number {
  return files.reduce((sum, f) => sum + f.sizeBytes, 0);
}
