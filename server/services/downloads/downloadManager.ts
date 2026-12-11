import { randomUUID } from 'node:crypto';
import { DownloadPart, DownloadRecord, DownloadStep, DownloadStore } from '../../store/downloadStore.js';
import { readDiskSpace } from '../../utils/diskSpace.js';
import { KeyedQueue } from '../../utils/keyedQueue.js';
import { isMovieFormat, UnreachableError } from '../arrRequest.js';
import { DownloadRemover } from '../downloadRemover.js';
import { QbitClient, QbitFileDto, QbitTorrentDto } from '../qbitClient.js';
import { ArrTitles, DownloadTarget, TitleInfo } from './arrTitles.js';
import { LibraryImporter } from './libraryImporter.js';
import { explainNothing, joinSentences, listEpisodes } from './downloadReasons.js';
import { hasAired } from './releaseReader.js';
import {
  DISK_RESERVE_GB,
  explainChoice,
  formatGB,
  isAutomatic,
  RankedRelease,
  Ranking,
  rankReleases,
} from './releaseRanking.js';
import { ReleaseSearch, SearchState } from './releaseSearch.js';
import { SubtitleFollower } from './subtitleFollower.js';
import { matchFiles } from './torrentFiles.js';
import { TORRENT_CATEGORY, TorrentInspector } from './torrentInspector.js';

const WATCH_MS = 3000;
const GB = 1024 ** 3;
const TEMPORARY_SERIES_MS = 10 * 60_000;
const READY_SHOWN_MS = 10 * 60_000;
const RESULT_SHOWN_MS = 14 * 24 * 60 * 60_000;
/** Torrents that are opened to look for the right files before giving up. */
const MAX_INSPECTIONS = 40;
const MAX_REFUSALS = 8;

const RUNNING_STEPS: DownloadStep[] = ['searching', 'checking', 'waiting', 'downloading', 'importing'];
const BROKEN_STATES = ['error', 'missingFiles'];
/** The files are complete, but not in their final place yet. */
const UNSETTLED_STATE = /^(?:moving|checking|allocating)/i;

export class AlreadyRunningError extends Error {}
class NothingFoundError extends Error {}

export interface LivePart {
  torrent: QbitTorrentDto;
  files: QbitFileDto[];
  /** When the last data arrived. */
  movedAt: number;
}

/** What the Pick Release window shows. */
type RankedSearch = SearchState & Ranking & { needsSubtitles: boolean };

type Inspection = { part: DownloadPart } | { refusal: string };

interface DownloadManagerDeps {
  store: DownloadStore;
  titles: ArrTitles;
  search: ReleaseSearch;
  inspector: TorrentInspector;
  importer: LibraryImporter;
  remover: DownloadRemover;
  qbit: QbitClient;
  subtitles: SubtitleFollower;
  storagePath: string;
  getMinSeeders: () => Promise<number>;
  refreshLibrary: () => Promise<void>;
}

/** Takes a download from the click to the library, and keeps track of every step. */
export class DownloadManager {
  private readonly tasks = new Map<string, { controller: AbortController; done: Promise<void> }>();
  private readonly live = new Map<string, LivePart>();
  private readonly opening = new KeyedQueue();
  private readonly importing = new KeyedQueue();
  private torrents: QbitTorrentDto[] = [];
  private watching = false;

  /** False while qBittorrent does not answer and the numbers are old. */
  isTorrentClientAnswering = true;

  constructor(private readonly deps: DownloadManagerDeps) {}

  /** Continues what was running before a restart. */
  resume(): void {
    for (const record of this.list()) {
      if (record.step === 'searching' || record.step === 'checking') {
        if (record.parts.length > 0) this.setStep(record, 'waiting');
        else if (record.pickedId) this.setStep(record, 'failed', 'The server restarted too early');
        else this.run(record);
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
    return new Set(this.list().flatMap((r) => r.parts.map((p) => p.hash)));
  }

  /** Space that is left once everything that is downloading has finished. */
  freeGB(): number | null {
    const disk = readDiskSpace(this.deps.storagePath);
    if (!disk) return null;
    const own = this.ownHashes();
    const seen = new Set(this.torrents.map((t) => t.hash.toLowerCase()));
    const running = this.torrents
      // Torrents that are only opened to read their files count once they are chosen
      .filter((t) => t.category !== TORRENT_CATEGORY || own.has(t.hash.toLowerCase()))
      .reduce((sum, t) => sum + t.amount_left, 0);
    const starting = this.list()
      .flatMap((r) => r.parts)
      .filter((p) => !p.imported && !seen.has(p.hash))
      .reduce((sum, p) => sum + bytesOf(p.files), 0);
    return Math.max(0, (disk.freeBytes - running - starting) / GB);
  }

  async searchReleases(
    target: DownloadTarget,
    season: number | null,
    opts: { signal: AbortSignal; fresh: boolean; onUpdate: (state: RankedSearch) => void }
  ): Promise<RankedSearch> {
    const minSeeders = await this.deps.getMinSeeders();
    const ranked = (state: SearchState, info: TitleInfo) => ({
      ...state,
      ...this.rank(state, info, season, minSeeders),
      needsSubtitles: !info.originalEnglish,
    });
    const { info, ...state } = await this.deps.search.search(target, season, {
      signal: opts.signal,
      fresh: opts.fresh,
      onUpdate: (partial, partialInfo) => opts.onUpdate(ranked(partial, partialInfo)),
    });
    return ranked(state, info);
  }

  findRunning(target: DownloadTarget, season: number | null): DownloadRecord | undefined {
    return this.list().find(
      (r) => isSameTitle(r.target, target) && r.season === season && RUNNING_STEPS.includes(r.step)
    );
  }

  async start(
    target: DownloadTarget,
    season: number | null,
    opts: { pickedId?: string; refusedIds?: string[] } = {}
  ): Promise<void> {
    if (this.findRunning(target, season)) {
      throw new AlreadyRunningError('This is already downloading');
    }
    for (const old of this.list()) {
      if (!isSameTitle(old.target, target) || old.season !== season) continue;
      await this.dropTorrents(old);
      this.drop(old);
    }
    const now = Date.now();
    const record: DownloadRecord = {
      id: randomUUID(),
      target,
      season,
      step: opts.pickedId ? 'checking' : 'searching',
      startedAt: now,
      changedAt: now,
      pickedId: opts.pickedId,
      parts: [],
      refusedIds: opts.refusedIds ?? [],
    };
    this.deps.store.records.set(record.id, record);
    this.deps.store.save();
    this.run(record);
  }

  /** Searches again. With `refuseCurrent`, the same release is not chosen twice. */
  async retry(id: string, { refuseCurrent }: { refuseCurrent: boolean }): Promise<void> {
    const record = this.getRecord(id);
    if (record.step === 'importing') throw new Error('It is being added to the library right now');
    const isDownloaded =
      record.parts.length > 0 &&
      record.parts.every((p) => p.imported || this.live.get(p.hash)?.torrent.progress === 1);
    if (record.step === 'failed' && isDownloaded && !refuseCurrent) {
      // Only the last step went wrong, so there is nothing to download again
      this.setStep(record, 'downloading');
      return;
    }
    const refusedIds = refuseCurrent
      ? [...record.refusedIds, ...record.parts.map((p) => p.release.id)]
      : [];
    await this.dropTorrents(record);
    Object.assign(record, {
      startedAt: Date.now(),
      pickedId: undefined,
      choice: undefined,
      note: undefined,
      subtitles: undefined,
      refusedIds,
    });
    this.setStep(record, 'searching');
    this.run(record);
  }

  /** Stops a download and removes all of its files, also those that are in the library already. */
  async cancel(id: string): Promise<void> {
    const record = this.getRecord(id);
    const isRunning = RUNNING_STEPS.includes(record.step);
    // Sonarr and Radarr cannot stop in the middle, so its files are removed right after
    if (record.step === 'importing') await this.tasks.get(id)?.done;
    const { parts } = record;
    const libraryFileIds = parts.flatMap((p) => p.libraryFileIds);
    const torrentHashes = parts
      .map((p) => p.hash)
      .filter((hash) => this.filesOfOthers(hash, record).size === 0);
    await this.dropTorrents(record);
    this.drop(record);
    if (!isRunning || parts.length === 0) return;
    await this.deps.remover.cancel(record.target, {
      seasons: record.season === null ? [] : [record.season],
      torrentHashes,
      libraryFileIds,
    });
  }

  /** Hides a result. Nothing is deleted. */
  async dismiss(id: string): Promise<void> {
    const record = this.getRecord(id);
    if (RUNNING_STEPS.includes(record.step)) throw new Error('This is still downloading');
    await this.dropTorrents(record);
    this.drop(record);
  }

  /** Ends everything that belongs to a title or a season, before its files are deleted. */
  async forget(target: DownloadTarget, season?: number): Promise<void> {
    for (const record of this.list()) {
      if (!isSameTitle(record.target, target)) continue;
      if (season !== undefined && record.season !== season) continue;
      await this.dropTorrents(record);
      this.drop(record);
    }
  }

  searchSubtitles(id: string): void {
    this.followSubtitles(this.getRecord(id));
  }

  private getRecord(id: string): DownloadRecord {
    const record = this.deps.store.records.get(id);
    if (!record) throw new Error('This download no longer exists');
    return record;
  }

  private run(record: DownloadRecord): void {
    this.perform(record, (signal) =>
      record.pickedId
        ? this.downloadPicked(record, record.pickedId, signal)
        : this.downloadBest(record, signal)
    );
  }

  private perform(record: DownloadRecord, work: (signal: AbortSignal) => Promise<void>): void {
    const controller = new AbortController();
    const done = work(controller.signal)
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        const reason = err instanceof Error ? err.message : 'Something went wrong';
        this.setStep(record, err instanceof NothingFoundError ? 'nothing' : 'failed', reason);
      })
      .finally(() => {
        if (this.tasks.get(record.id)?.controller === controller) this.tasks.delete(record.id);
      });
    this.tasks.set(record.id, { controller, done });
  }

  private async downloadPicked(
    record: DownloadRecord,
    releaseId: string,
    signal: AbortSignal
  ): Promise<void> {
    const { target, season } = record;
    // The window has just searched, so this answers from memory
    const { info, ...state } = await this.deps.search.search(target, season, { signal });
    const ranking = this.rank(state, info, season, await this.deps.getMinSeeders());
    const release = ranking.releases.find((r) => r.id === releaseId);
    if (!release) throw new Error('This release is no longer listed. Open Pick Release again.');

    record.arrId = info.arrId;
    const wanted = new Set(
      info.episodes.filter((e) => e.seasonNumber === season).map((e) => e.id)
    );
    const taken = await this.take(record, release, info, wanted, signal);
    if ('refusal' in taken) throw new Error(taken.refusal);
    await this.followUpcoming(record, info);
    this.setStep(record, 'waiting');
  }

  private async downloadBest(record: DownloadRecord, signal: AbortSignal): Promise<void> {
    const { target, season } = record;
    const { info, ...state } = await this.deps.search.search(target, season, { signal });
    const ranking = this.rank(state, info, season, await this.deps.getMinSeeders());
    record.arrId = info.arrId;
    record.note = ranking.skipped ?? undefined;
    this.setStep(record, 'checking');

    const missing = findMissing(info, season);
    if (season !== null && missing.size === 0) {
      const follows = await this.followUpcoming(record, info);
      throw new NothingFoundError(
        follows
          ? 'No episode has aired yet. New episodes will download by themselves.'
          : 'This season has no episodes yet.'
      );
    }

    const refusals: string[] = [];
    let inspections = 0;
    for (const release of ranking.releases) {
      if (!isAutomatic(release) || record.refusedIds.includes(release.id)) continue;
      if (!holdsMissing(release, info, season, missing)) continue;
      if (refusals.length >= MAX_REFUSALS || inspections >= MAX_INSPECTIONS) break;

      inspections += 1;
      const taken = await this.take(record, release, info, missing, signal);
      if ('refusal' in taken) {
        refusals.push(taken.refusal);
        record.refusedIds.push(release.id);
        continue;
      }
      record.choice ??= explainChoice(release, info.originalEnglish);
      taken.part.files.flatMap((f) => f.episodeIds).forEach((id) => missing.delete(id));
      if (missing.size === 0) break;
    }

    const follows = await this.followUpcoming(record, info);
    if (record.parts.length === 0) {
      const reason = explainNothing({ sites: state.sites, releases: ranking.releases, refusals });
      throw new NothingFoundError(
        joinSentences(reason, follows && 'New episodes will download by themselves.')
      );
    }
    if (missing.size > 0) {
      const numbers = info.episodes.filter((e) => missing.has(e.id)).map((e) => e.episodeNumber);
      record.note = joinSentences(record.note, `Nothing was found for ${listEpisodes(numbers)}.`);
    }
    this.setStep(record, 'waiting');
  }

  private rank(
    state: Pick<SearchState, 'releases'>,
    info: TitleInfo,
    season: number | null,
    minSeeders: number
  ): Ranking {
    return rankReleases(state.releases, {
      season,
      episodes: info.episodes,
      originalEnglish: info.originalEnglish,
      freeGB: this.freeGB(),
      minSeeders,
    });
  }

  /** Seasons of one series can be in the same torrent, so they open it one after another. */
  private take(
    record: DownloadRecord,
    release: RankedRelease,
    info: TitleInfo,
    wanted: Set<number>,
    signal: AbortSignal
  ): Promise<Inspection> {
    return this.opening.run(String(record.target.tmdbId), async () => {
      signal.throwIfAborted();
      const inspection = await this.inspect(record, release, info, wanted, signal);
      if ('part' in inspection) await this.addPart(record, inspection.part, signal);
      return inspection;
    });
  }

  /** Opens a torrent and keeps it only when the right files are inside and fit on the disk. */
  private async inspect(
    record: DownloadRecord,
    release: RankedRelease,
    info: TitleInfo,
    wanted: Set<number>,
    signal: AbortSignal
  ): Promise<Inspection> {
    const result = this.deps.search.findResult(release.id);
    if (!result) return { refusal: 'This release is no longer listed. Open Pick Release again.' };

    let opened: { hash: string; files: QbitFileDto[] };
    try {
      opened = await this.deps.inspector.inspect(result, {
        savePath: await this.deps.importer.findSaveFolder(info.source),
        isShared: (hash) => this.filesOfOthers(hash, record).size > 0,
        signal,
      });
    } catch (err) {
      signal.throwIfAborted();
      if (err instanceof UnreachableError) throw err;
      return { refusal: err instanceof Error ? err.message : 'The torrent could not be opened' };
    }

    const { hash, files } = opened;
    try {
      const match = await matchFiles(
        files,
        { info, season: record.season, episodeIds: wanted, release },
        this.deps.titles
      );
      signal.throwIfAborted();

      const needsGB = bytesOf(match.files) / GB;
      const refusal = this.refuse(record, match.files.length > 0, match.contains, needsGB);
      if (refusal) {
        await this.releaseTorrent(hash, [], record);
        return { refusal };
      }
      const chosen = [...match.files.map((f) => f.index), ...match.subtitleIndexes];
      const others = this.filesOfOthers(hash, record);
      const unwanted = files
        .map((f) => f.index)
        .filter((index) => !chosen.includes(index) && !others.has(index));
      await this.deps.qbit.setWanted(hash, unwanted, false);
      await this.deps.qbit.setWanted(hash, chosen, true);
      return {
        part: {
          hash,
          release: { ...release, needsGB: Number(needsGB.toFixed(2)) },
          files: match.files,
          imported: false,
          libraryFileIds: [],
        },
      };
    } catch (err) {
      await this.releaseTorrent(hash, [], record).catch(() => {});
      throw err;
    }
  }

  private refuse(
    { season }: DownloadRecord,
    hasFiles: boolean,
    contains: string,
    needsGB: number
  ): string | null {
    if (!hasFiles) {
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
    // Kept right away, so that a cancel from here on also finds the torrent
    record.parts.push(part);
    this.deps.store.save();
    if (record.season === null) {
      record.arrId ??= await this.deps.titles.addMovie(record.target);
      signal.throwIfAborted();
    }
    await this.deps.qbit.start(part.hash);
  }

  private async followUpcoming(record: DownloadRecord, info: TitleInfo): Promise<boolean> {
    if (record.season === null || !info.arrId) return false;
    return this.deps.importer.followUpcoming(info.arrId, record.season);
  }

  private async watch(): Promise<void> {
    if (this.watching) return;
    this.watching = true;
    try {
      this.torrents = await this.deps.qbit.getTorrents();
      for (const record of this.list()) {
        if (record.step === 'waiting' || record.step === 'downloading') await this.update(record);
      }
      this.isTorrentClientAnswering = true;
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
      this.live.set(hash, {
        torrent,
        files: await this.deps.qbit.getFiles(hash),
        movedAt: hasMoved ? Date.now() : before.movedAt,
      });
    }
    // A cancel may have come in between
    if (this.deps.store.records.get(record.id) !== record || this.tasks.has(record.id)) return;

    const torrents = open.map((p) => this.live.get(p.hash)!.torrent);
    if (torrents.every((t) => t.progress === 1 && !UNSETTLED_STATE.test(t.state))) {
      this.setStep(record, 'importing');
      // Seasons from the same torrent share a folder, so they are moved one after another
      this.perform(record, () =>
        this.importing.run(String(record.target.tmdbId), () => this.import(record))
      );
      return;
    }
    const hasData = torrents.some((t) => t.dlspeed > 0 || t.progress > 0);
    this.setStep(record, hasData ? 'downloading' : 'waiting');
  }

  private async import(record: DownloadRecord): Promise<void> {
    const source = isMovieFormat(record.target.format) ? 'radarr' : 'sonarr';
    if (!record.arrId) throw new Error('This title is no longer in the library.');
    for (const part of record.parts) {
      if (part.imported) continue;
      const { torrent } = this.live.get(part.hash)!;
      await this.deps.qbit.stop(part.hash);
      part.libraryFileIds = await this.deps.importer.import(source, record.arrId, torrent, part.files);
      part.imported = true;
      this.deps.store.save();
      await this.releaseTorrent(part.hash, part.files.map((f) => f.index), record);
    }
    // Jellyfin also notices new files by itself, only later
    await this.deps.refreshLibrary().catch(() => {});
    this.setStep(record, 'ready');
    this.followSubtitles(record);
  }

  private followSubtitles(record: DownloadRecord): void {
    if (record.step !== 'ready' || !record.arrId) return;
    const { arrId } = record;
    record.subtitles = 'searching';
    this.deps.store.save();
    this.perform(record, async (signal) => {
      const found = await this.deps.subtitles.follow(
        isMovieFormat(record.target.format) ? 'radarr' : 'sonarr',
        arrId,
        record.parts.flatMap((p) => p.files.flatMap((f) => f.episodeIds)),
        signal
      );
      record.subtitles = found ? 'found' : 'missing';
      record.changedAt = Date.now();
      this.deps.store.save();
    });
  }

  private async dropTorrents(record: DownloadRecord): Promise<void> {
    this.tasks.get(record.id)?.controller.abort();
    this.tasks.delete(record.id);
    const { parts } = record;
    record.parts = [];
    for (const { hash, files, imported } of parts) {
      if (!imported) await this.releaseTorrent(hash, files.map((f) => f.index), record);
    }
  }

  private drop(record: DownloadRecord): void {
    this.deps.store.records.delete(record.id);
    this.deps.store.save();
  }

  /** Removes a torrent, or only its own files while another season still needs the same one. */
  private async releaseTorrent(
    hash: string,
    indexes: number[],
    record: DownloadRecord
  ): Promise<void> {
    const others = this.filesOfOthers(hash, record);
    if (others.size > 0) {
      await this.deps.qbit.setWanted(hash, indexes.filter((i) => !others.has(i)), false);
      return;
    }
    this.live.delete(hash);
    await this.deps.qbit.deleteTorrents([hash], true);
  }

  private filesOfOthers(hash: string, record: DownloadRecord): Set<number> {
    const parts = this.list()
      .filter((r) => r.id !== record.id)
      .flatMap((r) => r.parts)
      .filter((p) => p.hash === hash && !p.imported);
    return new Set(parts.flatMap((p) => p.files.map((f) => f.index)));
  }

  private async tidy(): Promise<void> {
    const now = Date.now();
    for (const record of this.list()) {
      if (RUNNING_STEPS.includes(record.step) || this.tasks.has(record.id)) continue;
      const isSettled = record.step === 'ready' && record.subtitles !== 'missing';
      const shownFor = isSettled ? READY_SHOWN_MS : RESULT_SHOWN_MS;
      if (now - record.changedAt > shownFor) this.drop(record);
    }
    const { temporarySeries } = this.deps.store;
    for (const [seriesId, addedAt] of temporarySeries) {
      const inUse = this.list().some((r) => r.arrId === seriesId && RUNNING_STEPS.includes(r.step));
      if (inUse || now - addedAt < TEMPORARY_SERIES_MS) continue;
      temporarySeries.delete(seriesId);
      this.deps.store.save();
      await this.deps.titles.removeUnused(seriesId);
    }
  }

  private setStep(record: DownloadRecord, step: DownloadStep, reason?: string): void {
    if (record.step === step && record.reason === reason) return;
    Object.assign(record, { step, reason, changedAt: Date.now() });
    this.deps.store.save();
  }
}

function isSameTitle(a: DownloadTarget, b: DownloadTarget): boolean {
  return a.tmdbId === b.tmdbId && isMovieFormat(a.format) === isMovieFormat(b.format);
}

function bytesOf(files: { sizeBytes: number }[]): number {
  return files.reduce((sum, f) => sum + f.sizeBytes, 0);
}

/** Aired episodes without a file, or all aired ones when the season is complete already. */
function findMissing(info: TitleInfo, season: number | null): Set<number> {
  const aired = info.episodes.filter((e) => e.seasonNumber === season && hasAired(e));
  const missing = aired.filter((e) => !e.hasFile);
  return new Set((missing.length > 0 ? missing : aired).map((e) => e.id));
}

function holdsMissing(
  { episodes }: RankedRelease,
  info: TitleInfo,
  season: number | null,
  missing: Set<number>
): boolean {
  if (episodes === null) return true;
  return info.episodes.some(
    (e) => e.seasonNumber === season && missing.has(e.id) && episodes.includes(e.episodeNumber)
  );
}
