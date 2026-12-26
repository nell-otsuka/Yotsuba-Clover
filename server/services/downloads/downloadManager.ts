import { randomUUID } from 'node:crypto';
import {
  DownloadPart,
  DownloadPick,
  DownloadRecord,
  DownloadStep,
  DownloadStore,
  SavedReleaseRef,
} from '../../store/downloadStore.js';
import { DiskSpace } from '../../utils/diskSpace.js';
import { KeyedQueue } from '../../utils/keyedQueue.js';
import { isMovieFormat, UnreachableError } from '../arrRequest.js';
import { DownloadRemover } from '../downloadRemover.js';
import { ImportedMediaQuery, MovieMediaSnapshot } from '../jellyfinClient.js';
import { QbitClient, QbitFileDto, QbitTorrentDto } from '../qbitClient.js';
import { ArrTitles, DownloadTarget, ParsedRelease, TitleInfo } from './arrTitles.js';
import { LibraryImporter } from './libraryImporter.js';
import { DISK_RESERVE_GB, formatGB, RankedRelease, rankReleases } from './releaseRanking.js';
import { IndexerResult } from './prowlarrClient.js';
import { Release, SeasonChoice } from './releaseReader.js';
import { ReleaseSearch, SearchState } from './releaseSearch.js';
import { SubtitleFollower } from './subtitleFollower.js';
import { FileMatch, matchFiles } from './torrentFiles.js';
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
  /** Looks up Jellyfin item IDs right before a replacement import so subtitle rules clear only after import succeeds. */
  getReplacedItemIds?: (query: {
    tmdbId: number;
    mediaType: 'movie' | 'tv';
    season: number | null;
    episodes: number[];
  }) => Promise<string[]>;
  /** Runs after a replacement import succeeds with the pre-import Jellyfin item IDs. */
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
          this.setStep(record, 'failed', 'The server restarted too early');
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

  /** Downloads what the admin picked in Pick Release. Other episodes of the season keep going. */
  async start(
    target: DownloadTarget,
    season: SeasonChoice,
    picks: DownloadPick[],
    options?: { replacing?: boolean }
  ): Promise<void> {
    const episodes = this.episodesOf(picks, season);
    if (this.isRunning(target, season, episodes)) {
      throw new AlreadyRunningError('This is already downloading');
    }
    await this.forget(target, season, episodes);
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
      ...(options?.replacing ? { replacing: true } : {}),
    };
    this.deps.store.records.set(record.id, record);
    this.deps.store.save();
    this.run(record);
  }

  /** Downloads the same release again, or only adds it to the library when that is what failed. */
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
    // Some of several releases can be in the library already
    const imported = record.step === 'failed' ? record.parts.filter((p) => p.imported) : [];
    await this.dropTorrents(record);
    record.parts = imported;
    Object.assign(record, { startedAt: Date.now(), subtitles: undefined, missing: undefined });
    this.setStep(record, 'checking');
    this.run(record);
  }

  /**
   * Stops a download and removes its files, also when they were just added to the library. Of
   * several releases, those that finished earlier stay.
   */
  async cancel(id: string): Promise<void> {
    const record = this.getRecord(id);
    const isRunning = RUNNING_STEPS.includes(record.step);
    const isLast = record.parts.every((p) => p.imported);
    const finished = isLast ? [] : record.parts.filter((p) => p.imported);
    // Sonarr and Radarr cannot stop in the middle, so its files are removed right after
    if (record.step === 'importing') await this.tasks.get(id)?.done;
    const parts = record.parts.filter((p) => !finished.includes(p));
    const libraryFileIds = parts.flatMap((p) => p.libraryFileIds);
    const torrentHashes = parts
      .map((p) => p.hash)
      .filter((hash) => this.filesOfOthers(hash, record).size === 0);
    await this.dropTorrents(record);
    if (isRunning && parts.length > 0) {
      this.cancellingIds.add(record.id);
      try {
        await this.deps.remover.cancel(record.target, {
          seasons: record.season === null ? [] : [record.season],
          torrentHashes,
          libraryFileIds,
        });
      } finally {
        this.cancellingIds.delete(record.id);
      }
    }
    this.drop(record);
  }

  /** Hides a result. Nothing is deleted. */
  async dismiss(id: string): Promise<void> {
    const record = this.getRecord(id);
    if (RUNNING_STEPS.includes(record.step)) throw new Error('This is still downloading');
    await this.dropTorrents(record);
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
      const taken = record.parts.find((p) => p.release.id === pick.releaseId);
      if (taken) {
        if (!taken.imported) await this.deps.qbit.start(taken.hash);
        continue;
      }
      const found = picked.get(pick.releaseId);
      const inspection = found
        ? await this.take(record, pick, found, info, signal)
        : { refusal: NOT_LISTED };
      if ('refusal' in inspection) refusals.push(inspection.refusal);
      signal.throwIfAborted();
    }
    if (record.parts.every((p) => p.imported)) throw new Error(refusals[0] ?? NOT_LISTED);
    this.compareWithWanted(record);
    await this.followUpcoming(record, info);
    signal.throwIfAborted();
    this.setStep(record, 'waiting');
  }

  /** Episodes that none of the releases had can be picked again right away. */
  private compareWithWanted(record: DownloadRecord): void {
    const found = listFileEpisodes(record.parts);
    record.missing = wantedOf(record).filter((n) => !found.includes(n));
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
    const collect = () => {
      for (const { releaseId } of record.picks) {
        const release = search.findRelease(releaseId, season);
        const result = search.findResult(releaseId, season);
        if (release && result) picked.set(releaseId, { release, result });
      }
      return picked.size === record.picks.length;
    };
    if (collect()) return { info: await search.describe(record.target), picked };

    const { info } = await search.search(record.target, season, {
      signal,
      fresh: true,
      specials: season === 0 ? wantedOf(record) : undefined,
    });
    if (!collect()) {
      for (const { releaseId, release } of record.picks) {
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
    for (const part of record.parts) {
      if (!part.imported) {
        await this.deps.qbit.start(part.hash);
        signal.throwIfAborted();
      }
    }
    if (record.season && record.arrId) {
      await this.deps.importer.followUpcoming(record.arrId, record.season);
      signal.throwIfAborted();
    }
    this.setStep(record, 'waiting');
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
      const refusal = this.refuse(matches, needsGB, pick.episodes);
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
    return freeGB !== null && needsGB + DISK_RESERVE_GB > freeGB
      ? `This release needs ${formatGB(needsGB)}, ${formatGB(freeGB)} is free`
      : null;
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
      signal.throwIfAborted();
    }
    signal.throwIfAborted();
    await this.deps.qbit.start(part.hash);
  }

  private async followUpcoming(record: DownloadRecord, info: TitleInfo): Promise<boolean> {
    // Nobody waits for the next special
    if (!record.season || !info.arrId) return false;
    return this.deps.importer.followUpcoming(info.arrId, record.season);
  }

  private async watch(): Promise<void> {
    if (this.watching) return;
    this.watching = true;
    try {
      this.torrents = await this.deps.qbit.getTorrents();
      this.isTorrentClientAnswering = true;
      for (const record of this.list()) {
        if (record.step === 'waiting' || record.step === 'downloading') {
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
        this.setStep(record, 'failed', 'The torrent was removed in qBittorrent.');
        return;
      }
      if (BROKEN_STATES.includes(torrent.state)) {
        this.setStep(record, 'failed', 'qBittorrent cannot write the files. The disk may be full.');
        return;
      }
      const before = this.live.get(hash);
      const hasMoved = !before || torrent.dlspeed > 0 || torrent.progress !== before.torrent.progress;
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
    if (!record.arrId) throw new Error('This title is no longer in the library.');
    const episodes = listFileEpisodes(parts);
    let movieSnapshot: MovieMediaSnapshot | null = null;
    let replacedIds: string[] = [];
    if (record.replacing && parts.length > 0) {
      if (isMovie && this.deps.getMovieSnapshot) {
        movieSnapshot = await this.deps.getMovieSnapshot(record.target.tmdbId).catch(() => null);
      }
      if (this.deps.getReplacedItemIds && (isMovie || episodes.length > 0)) {
        replacedIds = await this.deps
          .getReplacedItemIds({
            tmdbId: record.target.tmdbId,
            mediaType: isMovie ? 'movie' : 'tv',
            season: record.season,
            episodes,
          })
          .catch(() => []);
      }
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
        { replacing: record.replacing, keepFiles: this.deps.keepsSeeding(), signal }
      );
      part.imported = true;
      this.deps.store.save();
      await this.finishTorrent(part, livePart.torrent, record);
    }
    if (replacedIds.length > 0) this.deps.onItemsReplaced?.(replacedIds);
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
