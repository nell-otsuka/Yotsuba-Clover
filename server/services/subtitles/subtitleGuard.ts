import type { SubtitleFitStatus, SubtitleFitStore } from '../../store/subtitleFitStore.js';
import { externalTrackKey, subtitleTrackKey } from '../../store/subtitleVisibilityStore.js';
import { fileNameOf } from '../../utils/fileName.js';
import { sleep } from '../../utils/sleep.js';
import { TICKS_PER_SEC } from '../../utils/ticks.js';
import type { BazarrClient, SubtitleFile } from '../bazarrClient.js';
import type { JellyfinClient, JellyfinItemDto } from '../jellyfinClient.js';
import type { ServiceKeyLoader } from '../serviceKeyLoader.js';
import { parseCues } from './cues.js';
import { readSpeechLevels, SPEECH_HZ, SPEECH_SAMPLE_RATE } from './speech.js';
import { FitResult, fitSubtitle } from './subtitleFit.js';

const FIRST_SWEEP_MS = 60_000;
const SWEEP_MS = 15 * 60_000;
/** Each replacement costs one of the few downloads a subtitle site allows per day. */
const MAX_REPLACEMENTS = 3;
const MAX_FAILURES = 3;
const KEPT_AUDIO = 4;
const FILE_CHANGE_WAIT_MS = 20_000;

interface SubtitleGuardDeps {
  bazarr: BazarrClient;
  jellyfin: JellyfinClient;
  keyLoader: ServiceKeyLoader;
  fits: SubtitleFitStore;
  pollMs?: number;
  /** False when an admin turned the check off. */
  isOn?: () => boolean;
}

function videoStem(filePath: string): string {
  return fileNameOf(filePath)
    .replace(/\.[^.]+$/, '')
    .toLowerCase();
}

/** Finds the video a subtitle file belongs to: `Film.en.hi.srt` sits beside `Film.mkv`. */
function findVideo(
  videos: Map<string, JellyfinItemDto>,
  file: SubtitleFile
): JellyfinItemDto | undefined {
  let stem = videoStem(file.path);
  for (let i = 0; i < 4; i++) {
    const video = videos.get(stem);
    if (video) return video;
    const dot = stem.lastIndexOf('.');
    if (dot < 0) return undefined;
    stem = stem.slice(0, dot);
  }
  return undefined;
}

/**
 * Compares every subtitle file with the speech of its video. A wrong speed or start is corrected,
 * and a file made for another film or cut is replaced.
 */
export class SubtitleGuard {
  private queue: Promise<unknown> = Promise.resolve();
  private timer: NodeJS.Timeout | null = null;
  private sweepQueued = false;
  private readonly audio = new Map<string, Promise<Float32Array>>();
  private readonly failures = new Map<string, number>();
  private readonly pollMs: number;

  constructor(private readonly deps: SubtitleGuardDeps) {
    this.pollMs = deps.pollMs ?? 1_000;
  }

  start(): void {
    const next = (delay: number) => {
      this.timer = setTimeout(() => {
        void this.sweep().finally(() => {
          if (this.timer) next(SWEEP_MS);
        });
      }, delay);
      this.timer.unref();
    };
    next(FIRST_SWEEP_MS);
  }

  stop(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  /** After a service was added, changed or removed, what could not be checked is tried again. */
  forget(): void {
    this.failures.clear();
    this.audio.clear();
  }

  /** Checks every subtitle file that is new or was replaced. */
  sweep(): Promise<void> {
    if (this.sweepQueued || this.deps.isOn?.() === false) return Promise.resolve();
    this.sweepQueued = true;
    return this.enqueue(async () => {
      this.sweepQueued = false;
      const files = await this.deps.bazarr.listSubtitleFiles();
      this.deps.fits.keepOnly(files);
      const open = files.filter((f) => !this.deps.fits.isKnown(f) && !this.hasGivenUp(f));
      if (open.length === 0) return;
      const videos = await this.loadVideos();
      for (const file of open) {
        const item = findVideo(videos, file);
        if (item) await this.settle(item.Id, file);
      }
    }).catch((err) => console.warn('[subtitles] check failed:', err));
  }

  /** Checks a file that was just downloaded by hand. The caller decides what to do when it is wrong. */
  checkFile(itemId: string, file: SubtitleFile): Promise<SubtitleFitStatus> {
    return this.enqueue(() => this.judge(itemId, file));
  }

  private enqueue<T>(work: () => Promise<T>): Promise<T> {
    const run = this.queue.then(work, work);
    this.queue = run.catch(() => undefined);
    return run;
  }

  private async findKey(): Promise<string> {
    const { keyLoader } = this.deps;
    return keyLoader.getKeys().jellyfin || (await keyLoader.ensureKeys()).jellyfin;
  }

  private hasGivenUp(file: SubtitleFile): boolean {
    return (this.failures.get(`${file.path}|${file.size}`) ?? 0) >= MAX_FAILURES;
  }

  private async loadVideos(): Promise<Map<string, JellyfinItemDto>> {
    const videos = new Map<string, JellyfinItemDto>();
    for (const item of await this.deps.jellyfin.getAllVideos(await this.findKey())) {
      const file = item.MediaSources?.[0]?.Path;
      if (file) videos.set(videoStem(file), item);
    }
    return videos;
  }

  /** Judges a file and replaces it until one fits. */
  private async settle(itemId: string, first: SubtitleFile): Promise<void> {
    const { bazarr, jellyfin } = this.deps;
    let file: SubtitleFile | undefined = first;
    for (let replaced = 0; file; replaced++) {
      try {
        if ((await this.judge(itemId, file)) !== 'wrong') return;
        console.log(`[subtitles] does not fit: ${fileNameOf(file.path)}`);
        // What cannot be replaced stays on the disk, but the player leaves it out
        if (replaced >= MAX_REPLACEMENTS || !(await bazarr.rejectSubtitle(file))) return;
      } catch (err) {
        const id = `${file.path}|${file.size}`;
        this.failures.set(id, (this.failures.get(id) ?? 0) + 1);
        console.warn(`[subtitles] could not check ${fileNameOf(file.path)}:`, err);
        return;
      }
      await jellyfin.refreshItem(await this.findKey(), itemId);
      file = await this.reload(file);
    }
  }

  private async judge(itemId: string, file: SubtitleFile): Promise<SubtitleFitStatus> {
    let current = file;
    let result = await this.compare(itemId, file);
    let status: SubtitleFitStatus = 'wrong';
    if (result.status !== 'fixable') {
      status = result.status;
    } else if (/\.srt$/i.test(file.path)) {
      await this.deps.bazarr.retimeSubtitle(file, result.timing);
      current = (await this.reload(file)) ?? file;
      result = await this.compare(itemId, current);
      if (result.status === 'fits') status = 'fixed';
      else if (result.status !== 'fixable') status = result.status;
    }
    this.deps.fits.set(itemId, externalTrackKey(file.path), {
      status,
      language: file.code2,
      path: current.path,
      size: current.size,
    });
    return status;
  }

  private async reload(file: SubtitleFile): Promise<SubtitleFile | undefined> {
    const files = await this.deps.bazarr.listSubtitleFiles();
    return files.find((f) => f.path === file.path && f.videoId === file.videoId);
  }

  private async compare(itemId: string, file: SubtitleFile): Promise<FitResult> {
    const { item, index } = await this.waitForTrack(itemId, file);
    const sourceId = item.MediaSources?.[0]?.Id || itemId;
    const text = await this.deps.jellyfin.getSubtitleText(
      await this.findKey(), itemId, sourceId, index, 'vtt'
    );
    return fitSubtitle(await this.speechOf(item, sourceId), parseCues(text));
  }

  /** Jellyfin only lists a new file after it looked at the folder again. */
  private async waitForTrack(
    itemId: string,
    file: SubtitleFile
  ): Promise<{ item: JellyfinItemDto; index: number }> {
    const deadline = Date.now() + FILE_CHANGE_WAIT_MS;
    let refreshed = false;
    for (;;) {
      const item = await this.deps.jellyfin.getVideo(await this.findKey(), itemId);
      const stream = item?.MediaSources?.[0]?.MediaStreams?.find(
        (s) =>
          s.Type === 'Subtitle' && s.IsExternal && subtitleTrackKey(s) === externalTrackKey(file.path)
      );
      if (item && stream) return { item, index: stream.Index };
      if (Date.now() > deadline) throw new Error('Jellyfin does not list the subtitle');
      if (!refreshed) {
        refreshed = true;
        await this.deps.jellyfin.refreshItem(await this.findKey(), itemId);
      }
      await sleep(this.pollMs);
    }
  }

  private speechOf(item: JellyfinItemDto, sourceId: string): Promise<Float32Array> {
    const id = `${sourceId}|${item.RunTimeTicks ?? ''}`;
    const known = this.audio.get(id);
    if (known) return known;
    const levels = this.readSpeech(item, sourceId);
    this.audio.set(id, levels);
    levels.catch(() => this.audio.delete(id));
    if (this.audio.size > KEPT_AUDIO) this.audio.delete(this.audio.keys().next().value!);
    return levels;
  }

  private async readSpeech(item: JellyfinItemDto, sourceId: string): Promise<Float32Array> {
    const levels = await readSpeechLevels(
      await this.deps.jellyfin.openSpeechAudio(
        await this.findKey(), item.Id, sourceId, SPEECH_SAMPLE_RATE
      )
    );
    // Half a film would make every subtitle look wrong
    const expected = ((item.RunTimeTicks ?? 0) / TICKS_PER_SEC) * SPEECH_HZ;
    if (levels.length === 0 || levels.length < expected * 0.95) {
      throw new Error('The audio ended too early');
    }
    return levels;
  }
}
