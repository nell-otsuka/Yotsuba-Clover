import type { DownloadPick, DownloadRecord, DownloadStep } from '../../store/downloadStore.js';
import { KeyedQueue } from '../../utils/keyedQueue.js';
import { isMovieFormat } from '../arrRequest.js';
import type { QbitTorrentDto } from '../qbitClient.js';
import type { DownloadTarget, TitleInfo } from './arrTitles.js';
import {
  followRecordSubtitles,
  tidyDownloads,
  updateActiveRecord,
} from './downloadCompletion.js';
import type { CompletionContext } from './downloadCompletion.js';
import { inspectPickedRelease, readReleaseContentsPreview } from './downloadInspection.js';
import type { InspectionContext } from './downloadInspection.js';
import {
  cancelRecord,
  createDownloadRecord,
  downloadRecordPicks,
  forgetMatchingRecords,
  resumeCheckingRecord,
  retryRecord,
  takePickedRelease,
} from './downloadRunner.js';
import type { RunnerContext } from './downloadRunner.js';
import {
  calculateFreeGB,
  dropSeedingCopiesForSizes,
  isSameSeason,
} from './downloadStorage.js';
import type { StorageContext } from './downloadStorage.js';
import {
  AlreadyRunningError,
  DownloadNotFoundError,
  isSameTitle,
  NOT_LISTED,
  ReleaseNotFoundError,
  RUNNING_STEPS,
  sharesEpisodes,
  uniqueNumbers,
  WATCH_MS,
} from './downloadTypes.js';
import type {
  DownloadManagerDeps,
  Inspection,
  LivePart,
  PickedRelease,
  RankedSearch,
  ReleaseContents,
  StartOptions,
  TaskEntry,
} from './downloadTypes.js';
import { rankReleases } from './releaseRanking.js';
import type { SeasonChoice } from './releaseReader.js';
import type { SearchState } from './releaseSearch.js';

export { AlreadyRunningError, DownloadNotFoundError, ReleaseNotFoundError, sharesEpisodes };
export type { LivePart, ReleaseContents };

/** Takes a download from the click to the library, and keeps track of every step. */
export class DownloadManager {
  private readonly tasks = new Map<string, TaskEntry>();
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
    const storage = this.storageContext();
    this.deps.remover.setActiveDownloadChecker?.((target) => this.hasOtherDownloads(target));
    this.deps.remover.setCopyRemover?.((sizes) => dropSeedingCopiesForSizes(storage, sizes));
  }

  /** Continues what was running before a restart. */
  resume(): void {
    const completion = this.completionContext();
    const runner = this.runnerContext();
    for (const record of this.list()) {
      if (record.step === 'checking') {
        if (record.picks.length > 1) {
          this.perform(record, (signal) => downloadRecordPicks(runner, record, signal));
        } else if (record.parts.length > 0) {
          this.perform(record, (signal) => resumeCheckingRecord(runner, record, signal));
        } else {
          this.setStep(record, 'failed', 'Yotsuba restarted before the files were checked. Try again.');
        }
      } else if (record.step === 'importing') this.setStep(record, 'downloading');
      else if (record.subtitles === 'searching') followRecordSubtitles(completion, record);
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
    return calculateFreeGB(this.deps.readSpace(), this.torrents, this.list());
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
  readContents(
    target: DownloadTarget,
    season: number,
    releaseId: string,
    signal: AbortSignal
  ): Promise<ReleaseContents> {
    return readReleaseContentsPreview(this.inspectionContext(), target, season, releaseId, signal);
  }

  /** Whether some of these episodes are downloading already. */
  isRunning(target: DownloadTarget, season: SeasonChoice, episodes: number[] | null): boolean {
    return this.list().some(
      (r) => isSameSeason(r, target, season, episodes) && RUNNING_STEPS.includes(r.step)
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
    const record = createDownloadRecord(this.deps.search, target, season, picks, options, episodes);
    this.deps.store.records.set(record.id, record);
    this.deps.store.save();
    const runner = this.runnerContext();
    this.perform(record, (signal) => downloadRecordPicks(runner, record, signal));
  }

  /** Goes on where it stopped, also when only adding it to the library failed. */
  retry(id: string): Promise<void> {
    return retryRecord(this.runnerContext(), this.getRecord(id));
  }

  /** Stops a download and deletes everything from it, also what is in the library already. */
  cancel(id: string): Promise<void> {
    return cancelRecord(this.runnerContext(), this.getRecord(id));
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
  forget(
    target: DownloadTarget,
    season?: SeasonChoice,
    episodes: number[] | null = null
  ): Promise<void> {
    return forgetMatchingRecords(this.runnerContext(), target, season, episodes);
  }

  searchSubtitles(id: string): void {
    followRecordSubtitles(this.completionContext(), this.getRecord(id));
  }

  private storageContext(): StorageContext {
    return {
      deps: this.deps,
      live: this.live,
      tasks: this.tasks,
      cancellingIds: this.cancellingIds,
      getTorrents: () => this.torrents,
      list: () => this.list(),
      drop: (record) => this.drop(record),
    };
  }

  private inspectionContext(): InspectionContext {
    return {
      storage: this.storageContext(),
      opening: this.opening,
      contents: this.contents,
      beginInspection: () => {
        this.activeInspections++;
      },
      endInspection: () => {
        this.activeInspections--;
      },
      freeGB: () => this.freeGB(),
    };
  }

  private runnerContext(): RunnerContext {
    return {
      inspection: this.inspectionContext(),
      inspect: (input) =>
        this.inspect(input.record, input.pick, input.found, input.info, input.signal),
      setStep: (record, step, reason) => this.setStep(record, step, reason),
      perform: (record, work) => this.perform(record, work),
    };
  }

  /** Used directly by cancellation tests to drive a single pick. */
  take(
    record: DownloadRecord,
    pick: DownloadPick,
    found: PickedRelease,
    info: TitleInfo,
    signal: AbortSignal
  ): Promise<Inspection> {
    return takePickedRelease(this.runnerContext(), { record, pick, found, info, signal });
  }

  private inspect(
    record: DownloadRecord,
    pick: DownloadPick,
    found: PickedRelease,
    info: TitleInfo,
    signal: AbortSignal
  ): Promise<Inspection> {
    return inspectPickedRelease(this.inspectionContext(), { record, pick, found, info, signal });
  }

  private completionContext(): CompletionContext {
    return {
      storage: this.storageContext(),
      importing: this.importing,
      isTorrentClientAnswering: () => this.isTorrentClientAnswering,
      activeInspections: () => this.activeInspections,
      setStep: (record, step, reason) => this.setStep(record, step, reason),
      perform: (record, work) => this.perform(record, work),
    };
  }

  private getRecord(id: string): DownloadRecord {
    const record = this.deps.store.records.get(id);
    if (!record) throw new DownloadNotFoundError('This download no longer exists');
    return record;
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

  private async watch(): Promise<void> {
    if (this.watching) return;
    if (this.deps.qbit.isOn === false) {
      // What was running goes on once qBittorrent is back
      this.isTorrentClientAnswering = false;
      return;
    }
    this.watching = true;
    const completion = this.completionContext();
    try {
      this.torrents = await this.deps.qbit.getTorrents();
      this.isTorrentClientAnswering = true;
      for (const record of this.list()) {
        const isActive = record.step === 'waiting' || record.step === 'downloading';
        if (isActive && !this.cancellingIds.has(record.id)) {
          await updateActiveRecord(completion, record).catch(() => {});
        }
      }
    } catch {
      this.isTorrentClientAnswering = false;
    }
    await tidyDownloads(completion).catch(() => {});
    this.watching = false;
  }

  private drop(record: DownloadRecord): void {
    this.deps.store.records.delete(record.id);
    this.deps.store.save();
  }

  private setStep(record: DownloadRecord, step: DownloadStep, reason?: string): void {
    if (record.step === step && record.reason === reason) return;
    Object.assign(record, { step, reason, changedAt: Date.now() });
    this.deps.store.save();
  }
}
