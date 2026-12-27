import { randomUUID } from 'node:crypto';
import type {
  DownloadPart,
  DownloadPick,
  DownloadRecord,
  DownloadStep,
  DownloadStore,
  SavedReleaseRef,
} from '../../store/downloadStore.js';
import type { DiskSpace } from '../../utils/diskSpace.js';
import { KeyedQueue } from '../../utils/keyedQueue.js';
import { isMovieFormat, UnreachableError } from '../arrRequest.js';
import type { DownloadRemover } from '../downloadRemover.js';
import type { ImportedMediaQuery, MovieMediaSnapshot } from '../jellyfinClient.js';
import type { QbitClient, QbitFileDto, QbitTorrentDto } from '../qbitClient.js';
import type { KeptTitle } from '../keptTitle.js';
import type { ArrTitles, DownloadTarget, ParsedRelease, TitleInfo } from './arrTitles.js';
import type { LibraryImporter } from './libraryImporter.js';
import { DISK_RESERVE_GB, formatGB, RankedRelease, rankReleases } from './releaseRanking.js';
import type { IndexerResult } from './prowlarrClient.js';
import { hasAired, Release, SeasonChoice } from './releaseReader.js';
import type { ReleaseSearch, SearchState } from './releaseSearch.js';
import type { SubtitleFollower } from './subtitleFollower.js';
import { FileMatch, matchFiles, WantedFile } from './torrentFiles.js';
import { isOwnTorrent, isSeeding, ownTags, seedingTag, TORRENT_CATEGORY, TorrentInspector } from './torrentInspector.js';

const WATCH_MS = 3000;
const GB = 1024 ** 3;
const TEMPORARY_SERIES_MS = 10 * 60_000;
const READY_SHOWN_MS = 10 * 60_000;
const RESULT_SHOWN_MS = 14 * 24 * 60 * 60_000;
/** The files of a release never change, but nobody asks for them again later. */
const CONTENTS_KEPT_MS = 30 * 60_000;

const NOT_LISTED = 'This release is no longer listed. Open Pick Release again.';
const RUNNING_STEPS: DownloadStep[] = ['searching', 'checking', 'waiting', 'downloading', 'importing'];
const BROKEN_STATES = ['error', 'missingFiles'];
/** Nobody sends anything. Everything else is waiting for something else. */
const STALLED_STATES = ['stalledDL', 'metaDL', 'forcedMetaDL'];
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
type RankedSearch = Omit<SearchState, 'releases'> & {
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

interface StartOptions {
  /** Something of it is installed, and goes. */
  replacing?: boolean;
  /** What is downloading of it goes. Without it, nothing starts. */
  replace?: boolean;
  /** Downloads of Sonarr and Radarr that go as well. */
  endsOthers?: { seasons: number[]; torrentHashes: string[] }[];
  /** Stays in the library when a cancel leaves nothing of a replaced title. */
  kept?: KeptTitle;
}

interface PickedRelease {
  release: Release;
  result: IndexerResult;
}

type SeasonMatch = FileMatch & { season: number | null };

/** One part for each season of the download. */
type Inspection = { parts: DownloadPart[] } | { refusal: string };

interface DownloadManagerDeps {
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

/** Takes a download from the click to the library, and keeps track of every step. */
export class DownloadManager {
  private readonly tasks = new Map<string, { controller: AbortController; done: Promise<void> }>();
  private readonly live = new Map<string, LivePart>();
  private readonly opening = new KeyedQueue();
  private readonly importing = new KeyedQueue();
  private readonly cancellingIds = new Set<string>();
  private readonly contents = new Map<string, { at: number; found: ReleaseContents }>();
  private torrents: QbitTorrentDto[] = [];
  private watching = false;
  private activeInspections = 0;

  /** False while qBittorrent does not answer and the numbers are old. */
  isTorrentClientAnswering = true;

  constructor(private readonly deps: DownloadManagerDeps) {
    this.deps.remover.setActiveDownloadChecker?.((target) => this.hasOtherDownloads(target));
    this.deps.remover.setCopyRemover?.((sizes) => this.dropSeedingCopies(sizes));
  }

  /** Continues what was running before a restart. */
  resume(): void {
    for (const record of this.list()) {
      if (record.step === 'checking') {
        if (record.picks.length > 1) {
          this.run(record);
        } else if (record.parts.length > 0) {
          this.perform(record, (signal) => this.resumeChecking(record, signal));
        } else {
          this.setStep(record, 'failed', 'Yotsuba restarted before the files were checked. Try again.');
        }
      } else if (record.step === 'importing') this.setStep(record, 'downloading');
      else if (record.subtitles === 'searching') this.followSubtitles(record);
    }
    void this.watch();
    setInterval(() => void this.watch(), WATCH_MS).unref();
  }

  list(): DownloadRecord[] {
    return [...this.deps.store.records.values()].sort((a, b) => b.startedAt - a.startedAt);
  }

  getLivePart(hash: string): LivePart | undefined {
    return this.live.get(hash);
  }

  getTorrents(): QbitTorrentDto[] {
    return this.torrents;
  }

  ownHashes(): Set<string> {
    return new Set(this.list().flatMap((r) => r.parts.map((p) => p.hash.toLowerCase())));
  }

  /** Space that is left once everything that is downloading has finished. */
  freeGB(): number | null {
    const disk = this.deps.readSpace();
    if (!disk) return null;
    const own = this.ownHashes();
    const seen = new Set<string>();
    let running = 0;
    for (const torrent of this.torrents) {
      const hash = torrent.hash.toLowerCase();
      if (seen.has(hash)) continue;
      seen.add(hash);
      // Torrents that are only opened to read their files count once they are chosen
      if (torrent.category !== TORRENT_CATEGORY || own.has(hash)) {
        const left = Number.isFinite(torrent.amount_left) ? Math.max(0, torrent.amount_left) : 0;
        running += left;
      }
    }
    const startingFiles = new Map<string, number>();
    for (const record of this.list()) {
      for (const part of record.parts) {
        const hash = part.hash.toLowerCase();
        if (part.imported || seen.has(hash)) continue;
        for (const file of part.files) {
          const key = `${hash}:${file.index}`;
          if (!startingFiles.has(key)) startingFiles.set(key, file.sizeBytes);
        }
      }
    }
    const starting = [...startingFiles.values()].reduce((sum, size) => sum + size, 0);
    return Math.max(0, (disk.freeBytes - running - starting) / GB);
  }

  async searchReleases(
    target: DownloadTarget,
    season: SeasonChoice,
    opts: {
      signal: AbortSignal;
      fresh: boolean;
      specials?: number[];
      onUpdate: (state: RankedSearch) => void;
    }
  ): Promise<RankedSearch> {
    const minSeeders = await this.deps.getMinSeeders();
    const ranked = (state: SearchState, info: TitleInfo) => ({
      ...state,
      releases: rankReleases(state.releases, {
        season,
        episodes: info.episodes,
        inOwnLanguage: info.inOwnLanguage,
        quality: this.deps.getQuality(),
        minSeeders,
      }),
      needsSubtitles: !info.inOwnLanguage,
    });
    const { info, ...state } = await this.deps.search.search(target, season, {
      signal: opts.signal,
      fresh: opts.fresh,
      specials: opts.specials,
      onUpdate: (partial, partialInfo) => opts.onUpdate(ranked(partial, partialInfo)),
    });
    return ranked(state, info);
  }

  /** Which episodes of the season these picks hold, null for all of them. */
  episodesOf(picks: DownloadPick[], season: SeasonChoice): number[] | null {
    const held = picks.map(({ releaseId, episodes }) => {
      const release = this.deps.search.findRelease(releaseId, season);
      if (!release) throw new ReleaseNotFoundError(NOT_LISTED);
      return typeof season === 'number' ? (episodes ?? release.episodes) : null;
    });
    return held.includes(null) ? null : uniqueNumbers(held.flatMap((numbers) => numbers ?? []));
  }

  /** Opens a release that a recent search found, to choose from the episodes inside. */
  async readContents(
    target: DownloadTarget,
    season: number,
    releaseId: string,
    signal: AbortSignal
  ): Promise<ReleaseContents> {
    const release = this.deps.search.findRelease(releaseId, season);
    const result = this.deps.search.findResult(releaseId, season);
    if (!release || !result) throw new ReleaseNotFoundError(NOT_LISTED);
    for (const [key, { at }] of this.contents) {
      if (Date.now() - at > CONTENTS_KEPT_MS) this.contents.delete(key);
    }
    const key = `${releaseId}:${season}`;
    const known = this.contents.get(key);
    if (known) return known.found;

    const info = await this.deps.search.describe(target);
    return this.opening.run(String(target.tmdbId), async () => {
      signal.throwIfAborted();
      this.activeInspections++;
      try {
        const { hash, files } = await this.open(result, info, signal);
        let match: SeasonMatch;
        try {
          const episodes = season === 0 ? release.episodes : null;
          [match] = await this.match(files, release, info, target, [season], episodes);
        } finally {
          await this.releaseTorrent(hash, []);
        }
        const found: ReleaseContents = {
          files: match.files
            .map((f) => ({ episodes: f.episodes, sizeGB: toGB(f.sizeBytes) }))
            .sort((a, b) => a.episodes[0] - b.episodes[0]),
          unknown: match.unknown.map((f) => ({
            name: f.name.split('/').pop()!,
            sizeGB: toGB(f.size),
          })),
        };
        this.contents.set(key, { at: Date.now(), found });
        return found;
      } finally {
        this.activeInspections--;
      }
    });
  }

  /** Whether some of these episodes are downloading already. */
  isRunning(target: DownloadTarget, season: SeasonChoice, episodes: number[] | null): boolean {
    return this.list().some(
      (r) => this.isSameSeason(r, target, season, episodes) && RUNNING_STEPS.includes(r.step)
    );
  }

  /** Whether another active, checking, or failed download record references the same title. */
  hasOtherDownloads(target: Pick<DownloadTarget, 'tmdbId' | 'format'>, excludeId?: string): boolean {
    return this.list().some(
      (r) =>
        r.id !== excludeId &&
        !this.cancellingIds.has(r.id) &&
        isSameTitle(r.target, target) &&
        (RUNNING_STEPS.includes(r.step) || r.step === 'failed')
    );
  }

  /** Whether an active replacement download is currently running for the given title. */
  isReplacing(mediaType: 'movie' | 'tv', tmdbId: number): boolean {
    if (tmdbId <= 0) return false;
    return this.list().some(
      (r) =>
        Boolean(r.replacing) &&
        !this.cancellingIds.has(r.id) &&
        RUNNING_STEPS.includes(r.step) &&
        r.target.tmdbId === tmdbId &&
        (isMovieFormat(r.target.format) ? 'movie' : 'tv') === mediaType
    );
  }

  isCancelling(id: string): boolean {
    return this.cancellingIds.has(id);
  }

  /** Downloads what the admin picked in Pick Release. Other episodes of the season keep going. */
  async start(
    target: DownloadTarget,
    season: SeasonChoice,
    picks: DownloadPick[],
    options: StartOptions = {}
  ): Promise<void> {
    const episodes = this.episodesOf(picks, season);
    if (!options.replace && this.isRunning(target, season, episodes)) {
      throw new AlreadyRunningError('This is already downloading');
    }
    const { search } = this.deps;
    const [picked] = picks.map(({ releaseId }) => search.findRelease(releaseId, season));
    const [firstSeason, ...alsoSeasons] = season === 'all' ? (picked?.seasons ?? []) : [season];
    const now = Date.now();
    const record: DownloadRecord = {
      id: randomUUID(),
      target,
      season: firstSeason,
      ...(alsoSeasons.length > 0 ? { alsoSeasons: alsoSeasons.map(Number) } : {}),
      step: 'checking',
      startedAt: now,
      changedAt: now,
      picks: picks.map((pick) => {
        const release = search.findRelease(pick.releaseId, season);
        const result = search.findResult(pick.releaseId, season);
        return { ...pick, ...(release ? { release: toSavedReleaseRef(release, result) } : {}) };
      }),
      episodes,
      parts: [],
      ...(options.replacing ? { replacing: true } : {}),
      ...(options.endsOthers?.length ? { endsOthers: options.endsOthers } : {}),
      ...(options.kept ? { kept: options.kept } : {}),
    };
    this.deps.store.records.set(record.id, record);
    this.deps.store.save();
    this.run(record);
  }

  /** Goes on where it stopped, also when only adding it to the library failed. */
  async retry(id: string): Promise<void> {
    const record = this.getRecord(id);
    if (record.step === 'importing') throw new Error('It is being added to the library right now');
    const isChecked = record.missing !== undefined || record.parts.length >= record.picks.length;
    const isDownloaded =
      isChecked &&
      record.parts.length > 0 &&
      record.parts.every(
        (p) =>
          p.imported ||
          (this.live.get(p.hash)?.torrent.progress ??
            this.torrents.find((t) => t.hash.toLowerCase() === p.hash.toLowerCase())?.progress) === 1
      );
    if (record.step === 'failed' && isDownloaded) {
      // Only the last step went wrong, so there is nothing to download again
      this.setStep(record, 'downloading');
      return;
    }
    this.tasks.get(id)?.controller.abort();
    // Only torrents that are gone have to be downloaded again
    const known = new Set((await this.deps.qbit.getTorrents()).map((t) => t.hash.toLowerCase()));
    record.parts = record.parts.filter((p) => p.imported || known.has(p.hash.toLowerCase()));
    Object.assign(record, { startedAt: Date.now(), subtitles: undefined, missing: undefined });
    this.setStep(record, 'checking');
    this.run(record);
  }

  /** Stops a download and deletes everything from it, also what is in the library already. */
  async cancel(id: string): Promise<void> {
    const record = this.getRecord(id);
    if (this.cancellingIds.has(id)) return;
    this.cancellingIds.add(id);
    let { parts } = record;
    try {
      // Sonarr and Radarr cannot stop in the middle, so its files are removed right after
      if (record.step === 'importing' && parts.some((p) => !p.imported)) {
        await this.tasks.get(id)?.done;
      }
      ({ parts } = record);
      await this.dropTorrents(record);
      const { target, arrId, season, followsSeason } = record;
      if (parts.length > 0 || (season === null && arrId !== undefined)) {
        const isWhole = followsSeason || record.picks.some((p) => !p.episodes);
        await this.deps.remover.cancelOwn(target, {
          arrId,
          season,
          episodeIds: season === null || isWhole ? null : episodeIdsOf(parts),
          libraryFileIds: parts.flatMap((p) => p.libraryFileIds),
        });
      }
      this.drop(record);
    } catch (err) {
      // The card stays, so that it can be cancelled again
      record.parts = parts;
      const reason = err instanceof Error ? err.message : 'Something went wrong';
      this.setStep(record, 'failed', `This was not cancelled completely. ${reason}`);
      throw err;
    } finally {
      this.cancellingIds.delete(id);
    }
  }

  /** Hides a finished download. Nothing is deleted. */
  dismiss(id: string): void {
    const record = this.getRecord(id);
    if (record.step !== 'ready') throw new Error('Only finished downloads can be removed from the list');
    this.tasks.get(id)?.controller.abort();
    this.tasks.delete(id);
    this.drop(record);
  }

  /** Ends everything that belongs to a title, a season or some of its episodes. */
  async forget(
    target: DownloadTarget,
    season?: SeasonChoice,
    episodes: number[] | null = null
  ): Promise<void> {
    for (const record of this.list()) {
      if (!isSameTitle(record.target, target)) continue;
      if (season !== undefined && !this.isSameSeason(record, target, season, episodes)) continue;
      if (record.step === 'importing') await this.tasks.get(record.id)?.done;
      await this.dropTorrents(record);
      this.drop(record);
    }
  }

  private isSameSeason(
    record: DownloadRecord,
    target: DownloadTarget,
    season: SeasonChoice,
    episodes: number[] | null
  ): boolean {
    const isCovered =
      season === 'all' ||
      record.season === season ||
      (season !== null && Boolean(record.alsoSeasons?.includes(season)));
    return (
      isSameTitle(record.target, target) &&
      isCovered &&
      sharesEpisodes(record.episodes, episodes)
    );
  }

  searchSubtitles(id: string): void {
    this.followSubtitles(this.getRecord(id));
  }

  private getRecord(id: string): DownloadRecord {
    const record = this.deps.store.records.get(id);
    if (!record) throw new DownloadNotFoundError('This download no longer exists');
    return record;
  }

  private run(record: DownloadRecord): void {
    this.perform(record, (signal) => this.downloadPicks(record, signal));
  }

  private perform(record: DownloadRecord, work: (signal: AbortSignal) => Promise<void>): void {
    const controller = new AbortController();
    const done = work(controller.signal)
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        const reason = err instanceof Error ? err.message : 'Something went wrong';
        this.setStep(record, 'failed', reason);
      })
      .catch((err) => console.error('[downloads] could not save what failed:', err))
      .finally(() => {
        if (this.tasks.get(record.id)?.controller === controller) this.tasks.delete(record.id);
      });
    this.tasks.set(record.id, { controller, done });
  }

  private async downloadPicks(record: DownloadRecord, signal: AbortSignal): Promise<void> {
    const { info, picked } = await this.findPicked(record, signal);
    record.arrId = info.arrId;
    record.needsSubtitles = !info.inOwnLanguage;
    const refusals: string[] = [];
    for (const pick of record.picks) {
      if (record.parts.some((p) => p.release.id === pick.releaseId)) continue;
      const found = picked.get(pick.releaseId);
      const inspection = found
        ? await this.take(record, pick, found, info, signal)
        : { refusal: NOT_LISTED };
      if ('refusal' in inspection) refusals.push(inspection.refusal);
      signal.throwIfAborted();
    }
    if (record.parts.every((p) => p.imported)) throw new Error(refusals[0] ?? NOT_LISTED);
    this.compareWithWanted(record, info);
    await this.begin(record, signal);
  }

  /** Everything is checked. The old files go first, so that nothing is stored twice. */
  private async begin(record: DownloadRecord, signal: AbortSignal): Promise<void> {
    await this.makeRoom(record, signal);
    for (const part of record.parts) {
      if (part.imported) continue;
      await this.deps.qbit.start(part.hash);
      signal.throwIfAborted();
    }
    // Nobody waits for the next special
    if (record.season && record.arrId) {
      const follows = await this.deps.importer.followUpcoming(record.arrId, record.season);
      if (follows) record.followsSeason = true;
      signal.throwIfAborted();
    }
    this.setStep(record, 'waiting');
  }

  /** Other downloads that hold some of the same episodes. */
  private findOverlapping(record: DownloadRecord, episodes: number[] | null): DownloadRecord[] {
    return this.list().filter(
      (r) =>
        r.id !== record.id &&
        !this.cancellingIds.has(r.id) &&
        this.isSameSeason(r, record.target, record.season, episodes)
    );
  }

  /** Ends the downloads that this one replaces, and deletes the files it replaces. */
  private async makeRoom(record: DownloadRecord, signal: AbortSignal): Promise<void> {
    const open = record.parts.filter((p) => !p.imported);
    if (open.length === 0) return;
    const episodes = record.season === null ? null : listFileEpisodes(open);
    // What is in the middle of something has to come to a stop first
    for (const other of this.findOverlapping(record, episodes)) {
      const isEarlier = other.startedAt < record.startedAt;
      if (other.step === 'importing' || (other.step === 'checking' && isEarlier)) {
        await this.tasks.get(other.id)?.done;
        signal.throwIfAborted();
      }
    }
    let isInstalled = Boolean(record.replacing);
    for (const other of this.findOverlapping(record, episodes)) {
      if (other.step === 'checking') continue;
      isInstalled = (await this.takeOut(other, episodes)) || isInstalled;
      signal.throwIfAborted();
    }
    for (const other of record.endsOthers ?? []) {
      await this.deps.remover.clear(record.target, other);
      isInstalled = true;
      signal.throwIfAborted();
    }
    if (!isInstalled) return;
    const { target, season, arrId } = record;
    const itemIds =
      (await this.deps
        .getReplacedItemIds?.({
          tmdbId: target.tmdbId,
          mediaType: season === null ? 'movie' : 'tv',
          season,
          episodes: episodes ?? [],
        })
        .catch(() => [])) ?? [];
    await this.deps.remover.deleteFiles(target, {
      arrId,
      episodeIds: season === null ? null : episodeIdsOf(open),
      except: record.parts.flatMap((p) => p.libraryFileIds),
    });
    if (itemIds.length > 0) this.deps.onItemsReplaced?.(itemIds);
    signal.throwIfAborted();
  }

  /** Takes episodes out of a download, or ends it when nothing is left. True when some were installed. */
  private async takeOut(record: DownloadRecord, episodes: number[] | null): Promise<boolean> {
    const isTaken = (file: WantedFile) =>
      episodes === null || file.episodes.every((n) => episodes.includes(n));
    const wasInstalled = record.parts.some((p) => p.imported && p.files.some(isTaken));
    if (record.parts.every((p) => p.files.every(isTaken))) {
      await this.dropTorrents(record);
      this.drop(record);
      return wasInstalled;
    }
    for (const part of record.parts) {
      const taken = part.files.filter(isTaken);
      if (taken.length === 0) continue;
      const isAll = taken.length === part.files.length;
      if (!part.imported && isAll) {
        await this.releaseTorrent(part.hash, this.partIndexes(part), record);
      } else if (!part.imported) {
        const others = this.filesOfOthers(part.hash, record);
        const unwanted = taken.map((f) => f.index).filter((index) => !others.has(index));
        await this.deps.qbit.setWanted(part.hash, unwanted, false);
      }
      part.files = part.files.filter((f) => !isTaken(f));
    }
    record.parts = record.parts.filter((p) => p.files.length > 0);
    record.picks = record.picks.flatMap((pick) => {
      const left = record.parts.filter((p) => p.release.id === pick.releaseId);
      return left.length > 0 ? [{ ...pick, episodes: listFileEpisodes(left) }] : [];
    });
    record.episodes = listFileEpisodes(record.parts);
    this.deps.store.save();
    return wasInstalled;
  }

  /** What `makeRoom` will free for these files. */
  private async measureRoom(record: DownloadRecord, matches: SeasonMatch[]): Promise<number> {
    let bytes = 0;
    for (const other of record.endsOthers ?? []) {
      const isOther = ({ hash }: QbitTorrentDto) => other.torrentHashes.includes(hash.toLowerCase());
      bytes += this.torrents.filter(isOther).reduce((sum, t) => sum + t.size, 0);
    }
    for (const { season, files } of matches) {
      const episodes =
        season === null ? null : uniqueNumbers(files.flatMap((f) => f.episodes));
      const overlapping = this.findOverlapping({ ...record, season }, episodes);
      for (const file of overlapping.flatMap((r) => r.parts.flatMap((p) => (p.imported ? [] : p.files)))) {
        if (!episodes || file.episodes.every((n) => episodes.includes(n))) bytes += file.sizeBytes;
      }
      if (record.replacing || overlapping.length > 0) {
        bytes += await this.deps.remover.measureFiles(record.target, {
          arrId: record.arrId,
          episodeIds: season === null ? null : files.flatMap((f) => f.episodeIds),
        });
      }
    }
    return bytes / GB;
  }

  /** Torrents that keep sharing files which were just deleted from the library. */
  private async dropSeedingCopies(sizes: number[]): Promise<void> {
    const { qbit, store } = this.deps;
    const deleted = new Set(sizes.filter((size) => size > 0));
    if (deleted.size === 0) return;
    const copies: string[] = [];
    for (const torrent of await qbit.getTorrents()) {
      const hash = torrent.hash.toLowerCase();
      if (!isSeeding(torrent, store.ownerTag) || this.filesOfOthers(hash).size > 0) continue;
      const files = await qbit.getFiles(hash);
      if (files.some((f) => deleted.has(f.size))) copies.push(hash);
    }
    await qbit.deleteTorrents(copies, true);
  }

  /** Episodes that none of the releases had can be picked again right away. */
  private compareWithWanted(record: DownloadRecord, info: TitleInfo): void {
    const found = listFileEpisodes(record.parts);
    const isWhole = Boolean(record.season) && record.picks.some((p) => !p.episodes);
    const wanted = isWhole
      ? info.episodes
          .filter((e) => e.seasonNumber === record.season && hasAired(e))
          .map((e) => e.episodeNumber)
      : wantedOf(record);
    record.missing = uniqueNumbers(wanted.filter((n) => !found.includes(n)));
    if (record.missing.length > 0) record.episodes = found;
  }

  /** What was picked is known from the last search, or found again after a restart. */
  private async findPicked(
    record: DownloadRecord,
    signal: AbortSignal
  ): Promise<{ info: TitleInfo; picked: Map<string, PickedRelease> }> {
    const { search } = this.deps;
    const season = record.alsoSeasons ? 'all' : record.season;
    const picked = new Map<string, PickedRelease>();
    const open = record.picks.filter(
      (pick) => !record.parts.some((p) => p.release.id === pick.releaseId)
    );
    const collect = () => {
      for (const { releaseId } of open) {
        const release = search.findRelease(releaseId, season);
        const result = search.findResult(releaseId, season);
        if (release && result) picked.set(releaseId, { release, result });
      }
      return picked.size === open.length;
    };
    if (collect()) return { info: await search.describe(record.target), picked };

    const { info } = await search.search(record.target, season, {
      signal,
      fresh: true,
      specials: season === 0 ? wantedOf(record) : undefined,
    });
    if (!collect()) {
      for (const { releaseId, release } of open) {
        const result = release && toFallbackResult(release);
        if (result && !picked.has(releaseId)) {
          picked.set(releaseId, { release: toRelease(release), result });
        }
      }
    }
    return { info, picked };
  }

  private async resumeChecking(record: DownloadRecord, signal: AbortSignal): Promise<void> {
    signal.throwIfAborted();
    if (record.season === null && !record.arrId) {
      record.arrId = await this.deps.titles.addMovie(record.target);
      this.deps.store.save();
      signal.throwIfAborted();
    }
    await this.begin(record, signal);
  }

  /** Seasons of one series can be in the same torrent, so they open it one after another. */
  private take(
    record: DownloadRecord,
    pick: DownloadPick,
    found: PickedRelease,
    info: TitleInfo,
    signal: AbortSignal
  ): Promise<Inspection> {
    return this.opening.run(String(record.target.tmdbId), async () => {
      signal.throwIfAborted();
      this.activeInspections++;
      try {
        const inspection = await this.inspect(record, pick, found, info, signal);
        if ('parts' in inspection) {
          const [own, ...others] = inspection.parts;
          try {
            signal.throwIfAborted();
            if (record.alsoSeasons) this.splitSeasons(record, others, info);
            await this.addPart(record, own, signal);
          } catch (err) {
            if (signal.aborted) {
              await this.releaseTorrent(own.hash, this.partIndexes(own), record).catch(() => {});
            }
            throw err;
          }
        }
        return inspection;
      } finally {
        this.activeInspections--;
      }
    });
  }

  /** Every season goes its own way from here, although they all come from one torrent. */
  private splitSeasons(record: DownloadRecord, parts: DownloadPart[], info: TitleInfo): void {
    const isInstalled = (season: number | null) =>
      info.episodes.some((e) => e.seasonNumber === season && e.hasFile);
    const { alsoSeasons = [], ...shared } = record;
    delete record.alsoSeasons;
    record.replacing = isInstalled(record.season);
    alsoSeasons.forEach((season, i) => {
      const other: DownloadRecord = {
        ...shared,
        id: randomUUID(),
        season,
        parts: [parts[i]],
        replacing: isInstalled(season),
      };
      this.compareWithWanted(other, info);
      this.deps.store.records.set(other.id, other);
      this.perform(other, (signal) => this.resumeChecking(other, signal));
    });
  }

  private async open(
    result: IndexerResult,
    info: TitleInfo,
    signal: AbortSignal,
    record?: DownloadRecord
  ): Promise<{ hash: string; files: QbitFileDto[] }> {
    return this.deps.inspector.inspect(result, {
      savePath: await this.deps.importer.findSaveFolder(info.source),
      isShared: (hash) => this.filesOfOthers(hash, record).size > 0,
      signal,
    });
  }

  /** Finds the files of each season, or only those of some episodes. */
  private async match(
    files: QbitFileDto[],
    release: Release,
    info: TitleInfo,
    target: DownloadTarget,
    seasons: (number | null)[],
    episodes: number[] | null
  ): Promise<SeasonMatch[]> {
    const parsed = new Map<string, Promise<ParsedRelease>>();
    const titles: Pick<ArrTitles, 'parse'> = {
      parse: (source, name) => {
        const known = parsed.get(name) ?? this.deps.titles.parse(source, name);
        parsed.set(name, known);
        return known;
      },
    };
    const matches: SeasonMatch[] = [];
    for (const season of seasons) {
      const specials =
        season === 0
          ? await this.deps.titles.describeSpecials(target, info, episodes ?? [])
          : undefined;
      const wanted = info.episodes.filter(
        (e) => e.seasonNumber === season && (!episodes || episodes.includes(e.episodeNumber))
      );
      const episodeIds = new Set(wanted.map((e) => e.id));
      const request = { info, season, episodeIds, release, specials };
      matches.push({ season, ...(await matchFiles(files, request, titles)) });
    }
    return matches;
  }

  /** Opens a torrent and keeps it only when the right files are inside and fit on the disk. */
  private async inspect(
    record: DownloadRecord,
    pick: DownloadPick,
    { release, result }: PickedRelease,
    info: TitleInfo,
    signal: AbortSignal
  ): Promise<Inspection> {
    let opened: { hash: string; files: QbitFileDto[] };
    try {
      opened = await this.open(result, info, signal, record);
    } catch (err) {
      signal.throwIfAborted();
      if (err instanceof UnreachableError) throw err;
      return { refusal: err instanceof Error ? err.message : 'The torrent could not be opened' };
    }

    const { hash, files } = opened;
    let indexesToRelease: number[] = [];
    try {
      const seasons = [record.season, ...(record.alsoSeasons ?? [])];
      const matches = await this.match(files, release, info, record.target, seasons, pick.episodes);
      signal.throwIfAborted();

      const needsGB = bytesOf(matches.flatMap((m) => m.files)) / GB;
      const roomGB = await this.measureRoom(record, matches);
      signal.throwIfAborted();
      const refusal = this.refuse(matches, needsGB, roomGB, pick.episodes);
      if (refusal) {
        await this.releaseTorrent(hash, [], record);
        return { refusal };
      }
      const chosen = matches.flatMap((m) => [...m.files.map((f) => f.index), ...m.subtitleIndexes]);
      const others = this.filesOfOthers(hash, record);
      const unwanted = files
        .filter((f) => f.progress < 1)
        .map((f) => f.index)
        .filter((index) => !chosen.includes(index) && !others.has(index));
      await this.deps.qbit.setWanted(hash, unwanted, false);
      indexesToRelease = chosen;
      await this.deps.qbit.setWanted(hash, chosen, true);
      signal.throwIfAborted();
      return {
        parts: matches.map((match) => ({
          hash,
          release,
          files: match.files,
          subtitleIndexes: match.subtitleIndexes,
          imported: false,
          libraryFileIds: [],
        })),
      };
    } catch (err) {
      await this.releaseTorrent(hash, indexesToRelease, record).catch(() => {});
      throw err;
    }
  }

  private refuse(
    matches: { season: number | null; files: unknown[]; contains: string }[],
    needsGB: number,
    roomGB: number,
    episodes: number[] | null
  ): string | null {
    const missing = matches.find((m) => m.files.length === 0);
    if (missing) {
      const { season, contains } = missing;
      if (season === 0) return 'It is not sure which file is this special. Try another release.';
      if (episodes) return 'The chosen episodes are not in this release';
      return `This release contains ${contains}, not ${season === null ? 'this movie' : `Season ${season}`}`;
    }
    const freeGB = this.freeGB();
    if (freeGB === null || needsGB + DISK_RESERVE_GB <= freeGB + roomGB) return null;
    const free = `${formatGB(freeGB + roomGB)} is free`;
    return `This release needs ${formatGB(needsGB)}, ${free}${roomGB > 0 ? ' without the old files' : ''}`;
  }

  private async addPart(
    record: DownloadRecord,
    part: DownloadPart,
    signal: AbortSignal
  ): Promise<void> {
    signal.throwIfAborted();
    // Kept right away, so that a cancel from here on also finds the torrent
    record.parts.push(part);
    this.deps.store.save();
    if (record.season === null) {
      record.arrId ??= await this.deps.titles.addMovie(record.target);
      this.deps.store.save();
      signal.throwIfAborted();
    }
  }

  private async watch(): Promise<void> {
    if (this.watching) return;
    if (this.deps.qbit.isOn === false) {
      // What was running goes on once qBittorrent is back
      this.isTorrentClientAnswering = false;
      return;
    }
    this.watching = true;
    try {
      this.torrents = await this.deps.qbit.getTorrents();
      this.isTorrentClientAnswering = true;
      for (const record of this.list()) {
        const isActive = record.step === 'waiting' || record.step === 'downloading';
        if (isActive && !this.cancellingIds.has(record.id)) {
          await this.update(record).catch(() => {});
        }
      }
    } catch {
      this.isTorrentClientAnswering = false;
    }
    await this.tidy().catch(() => {});
    this.watching = false;
  }

  private async update(record: DownloadRecord): Promise<void> {
    const open = record.parts.filter((p) => !p.imported);
    for (const { hash } of open) {
      const torrent = this.torrents.find((t) => t.hash.toLowerCase() === hash);
      if (!torrent) {
        this.setStep(record, 'failed', 'The torrent was removed in qBittorrent');
        return;
      }
      if (BROKEN_STATES.includes(torrent.state)) {
        this.setStep(record, 'failed', 'qBittorrent cannot write the files. The disk may be full.');
        return;
      }
      const before = this.live.get(hash);
      const hasMoved =
        !before ||
        !STALLED_STATES.includes(torrent.state) ||
        torrent.progress !== before.torrent.progress;
      let files: QbitFileDto[];
      try {
        files = await this.deps.qbit.getFiles(hash);
      } catch {
        // Isolate a single torrent's getFiles failure so qBittorrent is not marked offline
        if (!before) return;
        files = before.files;
      }
      this.live.set(hash, {
        torrent,
        files,
        movedAt: hasMoved ? Date.now() : before.movedAt,
      });
    }
    // A cancel may have come in between
    if (this.deps.store.records.get(record.id) !== record || this.tasks.has(record.id)) return;
    if (this.cancellingIds.has(record.id)) return;

    const torrents = open.flatMap((p) => {
      const part = this.live.get(p.hash);
      return part ? [part.torrent] : [];
    });
    if (torrents.length !== open.length) return;
    if (torrents.every(isComplete)) {
      this.setStep(record, 'importing');
      // Seasons from the same torrent share a folder, so they are moved one after another
      this.perform(record, (signal) =>
        this.importing.run(String(record.target.tmdbId), () => this.import(record, signal))
      );
      return;
    }
    const done = open.filter((_, i) => isComplete(torrents[i]));
    if (done.length > 0) {
      // One slow release must not keep the finished ones out of the library
      this.setStep(record, 'importing');
      this.perform(record, (signal) =>
        this.importing.run(String(record.target.tmdbId), async () => {
          await this.importParts(record, done, signal);
          await this.deps.refreshLibrary().catch(() => {});
          signal.throwIfAborted();
          this.setStep(record, 'downloading');
        })
      );
      return;
    }
    const hasData = torrents.some((t) => t.dlspeed > 0 || t.progress > 0);
    this.setStep(record, hasData ? 'downloading' : 'waiting');
  }

  private async import(record: DownloadRecord, signal: AbortSignal): Promise<void> {
    const isMovie = isMovieFormat(record.target.format);
    const open = record.parts.filter((p) => !p.imported);
    const movieSnapshot = await this.importParts(record, open, signal);
    await this.deps.refreshLibrary().catch(() => {});
    if (this.deps.waitForLibrary) {
      await this.deps.waitForLibrary(
        {
          tmdbId: record.target.tmdbId,
          mediaType: isMovie ? 'movie' : 'tv',
          season: record.season,
          episodes: listFileEpisodes(record.parts),
          ...(movieSnapshot
            ? {
                excludeJellyfinId: movieSnapshot.jellyfinId,
                previousMediaPath: movieSnapshot.path,
                previousMediaSize: movieSnapshot.size,
              }
            : {}),
        },
        signal
      ).catch(() => {});
    }
    signal.throwIfAborted();
    this.setStep(record, 'ready');
    if (record.needsSubtitles !== false) {
      this.followSubtitles(record);
    }
  }

  /** Answers what a replaced movie was before. */
  private async importParts(
    record: DownloadRecord,
    parts: DownloadPart[],
    signal: AbortSignal
  ): Promise<MovieMediaSnapshot | null> {
    signal.throwIfAborted();
    const isMovie = isMovieFormat(record.target.format);
    if (!record.arrId) throw new Error('This title is no longer in the library');
    let movieSnapshot: MovieMediaSnapshot | null = null;
    if (record.replacing && isMovie && parts.length > 0 && this.deps.getMovieSnapshot) {
      movieSnapshot = await this.deps.getMovieSnapshot(record.target.tmdbId).catch(() => null);
    }
    for (const part of parts) {
      signal.throwIfAborted();
      const livePart = this.live.get(part.hash);
      if (!livePart) throw new Error('The torrent state is no longer available. Try again.');
      await this.deps.qbit.stop(part.hash);
      part.libraryFileIds = await this.deps.importer.import(
        isMovie ? 'radarr' : 'sonarr',
        record.arrId,
        livePart.torrent,
        part.files,
        {
          keepFiles: this.deps.keepsSeeding(),
          signal,
          onPartlyAdded: (ids) => {
            part.libraryFileIds = ids;
            this.deps.store.save();
          },
        }
      );
      part.imported = true;
      this.deps.store.save();
      await this.finishTorrent(part, livePart.torrent, record);
    }
    return movieSnapshot;
  }

  private followSubtitles(record: DownloadRecord): void {
    const subtitles = this.deps.getSubtitles();
    if (!subtitles || record.step !== 'ready' || !record.arrId) return;
    const prior = this.tasks.get(record.id);
    if (prior) {
      prior.controller.abort();
      this.tasks.delete(record.id);
    }
    const { arrId } = record;
    record.subtitles = 'searching';
    this.deps.store.save();
    this.perform(record, async (signal) => {
      try {
        const found = await subtitles.follow(
          isMovieFormat(record.target.format) ? 'radarr' : 'sonarr',
          arrId,
          record.parts.flatMap((p) => p.files.flatMap((f) => f.episodeIds)),
          signal
        );
        if (signal.aborted) return;
        record.subtitles = found ? 'found' : 'missing';
      } catch (err) {
        if (signal.aborted) return;
        console.warn('[downloads] subtitle follow failed:', err);
        record.subtitles = undefined;
      }
      record.changedAt = Date.now();
      this.deps.store.save();
    });
  }

  private async dropTorrents(record: DownloadRecord): Promise<void> {
    this.tasks.get(record.id)?.controller.abort();
    this.tasks.delete(record.id);
    const toRemove = record.parts.filter((p) => !p.imported);
    const failed = new Set<DownloadPart>();
    let firstErr: unknown;
    for (const part of toRemove) {
      try {
        await this.releaseTorrent(part.hash, this.partIndexes(part), record);
      } catch (err) {
        failed.add(part);
        firstErr ??= err;
      }
    }
    if (firstErr !== undefined) {
      record.parts = record.parts.filter((p) => p.imported || failed.has(p));
      this.deps.store.save();
      throw firstErr;
    }
    record.parts = [];
    this.deps.store.save();
  }

  private drop(record: DownloadRecord): void {
    this.deps.store.records.delete(record.id);
    this.deps.store.save();
  }

  /** What happens to a torrent once its files are in the library. */
  private async finishTorrent(
    part: DownloadPart,
    torrent: QbitTorrentDto,
    record: DownloadRecord
  ): Promise<void> {
    if (!this.deps.keepsSeeding()) {
      await this.releaseTorrent(part.hash, this.partIndexes(part), record);
      return;
    }
    const { qbit, store } = this.deps;
    if (this.filesOfOthers(part.hash, record).size === 0) {
      this.live.delete(part.hash);
      await qbit.addTag(part.hash, seedingTag(store.ownerTag));
      await qbit.deleteTags(ownTags(torrent, store.ownerTag));
      await qbit.setForced(part.hash, false);
    }
    await qbit.start(part.hash);
  }

  /** Removes a torrent, or only its own files while another season still needs the same one. */
  private async releaseTorrent(
    hash: string,
    indexes: number[],
    record?: DownloadRecord
  ): Promise<void> {
    const others = this.filesOfOthers(hash, record);
    if (others.size > 0) {
      await this.deps.qbit.setWanted(hash, indexes.filter((i) => !others.has(i)), false);
      return;
    }
    this.live.delete(hash);
    const torrent = this.torrents.find((t) => t.hash.toLowerCase() === hash);
    if (torrent && isSeeding(torrent, this.deps.store.ownerTag)) {
      const files = await this.deps.qbit.getFiles(hash);
      const unfinished = files.filter((f) => indexes.includes(f.index) && f.progress < 1);
      await this.deps.qbit.setWanted(hash, unfinished.map((f) => f.index), false);
      await this.deps.qbit.start(hash);
      return;
    }
    await this.deps.qbit.deleteTorrents([hash], true);
    if (torrent) {
      await this.deps.qbit.deleteTags(ownTags(torrent, this.deps.store.ownerTag)).catch(() => {});
    }
  }

  private partIndexes(part: DownloadPart): number[] {
    return [...part.files.map((f) => f.index), ...(part.subtitleIndexes ?? [])];
  }

  private filesOfOthers(hash: string, record?: DownloadRecord): Set<number> {
    const parts = this.list()
      .filter((r) => r.id !== record?.id)
      .flatMap((r) => r.parts)
      .filter((p) => p.hash === hash && !p.imported);
    return new Set(parts.flatMap((p) => this.partIndexes(p)));
  }

  private async tidy(): Promise<void> {
    const now = Date.now();
    for (const record of this.list()) {
      if (RUNNING_STEPS.includes(record.step) || this.tasks.has(record.id)) continue;
      const isSettled = record.step === 'ready' && record.subtitles !== 'missing';
      const shownFor = isSettled ? READY_SHOWN_MS : RESULT_SHOWN_MS;
      if (now - record.changedAt > shownFor) this.drop(record);
    }
    if (
      this.isTorrentClientAnswering &&
      this.activeInspections === 0 &&
      !this.list().some((r) => r.step === 'checking')
    ) {
      const own = this.ownHashes();
      const orphans = this.torrents
        .filter((t) => isOwnTorrent(t, this.deps.store.ownerTag) && !own.has(t.hash.toLowerCase()))
        .map((t) => t.hash.toLowerCase());
      if (orphans.length > 0) {
        await this.deps.qbit.deleteTorrents(orphans, true).catch(() => {});
      }
    }
    const { temporarySeries } = this.deps.store;
    for (const [seriesId, addedAt] of [...temporarySeries]) {
      const inUse = this.list().some(
        (r) =>
          (r.step === 'checking' && !r.arrId) ||
          (r.arrId === seriesId &&
            (RUNNING_STEPS.includes(r.step) || this.tasks.has(r.id) || r.step === 'failed'))
      );
      if (inUse || now - addedAt < TEMPORARY_SERIES_MS) continue;
      try {
        await this.deps.titles.removeUnused(seriesId);
        temporarySeries.delete(seriesId);
        this.deps.store.save();
      } catch {
        // Keep in temporarySeries so a later pass can retry removal
      }
    }
  }

  private setStep(record: DownloadRecord, step: DownloadStep, reason?: string): void {
    if (record.step === step && record.reason === reason) return;
    Object.assign(record, { step, reason, changedAt: Date.now() });
    this.deps.store.save();
  }
}

function isComplete({ progress, state }: QbitTorrentDto): boolean {
  return progress === 1 && !UNSETTLED_STATE.test(state);
}

function uniqueNumbers(numbers: number[]): number[] {
  return [...new Set(numbers)].sort((a, b) => a - b);
}

function wantedOf({ picks }: DownloadRecord): number[] {
  return uniqueNumbers(picks.flatMap((p) => p.episodes ?? []));
}

function episodeIdsOf(parts: DownloadPart[]): number[] {
  return uniqueNumbers(parts.flatMap((p) => p.files.flatMap((f) => f.episodeIds)));
}

function listFileEpisodes(parts: DownloadPart[]): number[] {
  return uniqueNumbers(parts.flatMap((p) => p.files.flatMap((f) => f.episodes)));
}

function isSameTitle(
  a: Pick<DownloadTarget, 'tmdbId' | 'format'>,
  b: Pick<DownloadTarget, 'tmdbId' | 'format'>
): boolean {
  return a.tmdbId === b.tmdbId && isMovieFormat(a.format) === isMovieFormat(b.format);
}

function toSavedReleaseRef(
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

function toRelease(ref: SavedReleaseRef): Release {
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

function toFallbackResult(ref: SavedReleaseRef): IndexerResult | undefined {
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

const toGB = (bytes: number) => Number((bytes / GB).toFixed(2));

function bytesOf(files: { sizeBytes: number }[]): number {
  return files.reduce((sum, f) => sum + f.sizeBytes, 0);
}
