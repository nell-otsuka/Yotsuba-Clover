import fs from 'node:fs';
import path from 'node:path';
import { normalizeUserId } from '../utils/userId.js';
import { readJsonFile, writeJsonFile } from './jsonFile.js';

/** What happened to one episode or movie in a rewatch. */
export interface RewatchedEpisode {
  at: string;
  isDone?: boolean;
  /** Where it stopped, while it is not done. */
  ticks?: number;
  /** Marked as not watched by hand, which counts more than the list on AniList. */
  isUnseen?: boolean;
}

export interface Rewatch {
  /** Jellyfin id of the series or movie. */
  itemId: string;
  isMovie: boolean;
  /** Only these are watched again. A movie counts as season 1. */
  seasons: number[];
  startedAt: string;
  /** Where it stands in Continue Watching before anything was played. */
  sortedAt: string;
  /** By `<season>:<episode>`, which stays the same when a file is replaced. */
  episodes: Record<string, RewatchedEpisode>;
  /** When each episode was seen before, to bring that back at the end. */
  before: Record<string, string>;
}

/** How far AniList knows about a rewatch, for one entry. */
export interface RewatchEntry {
  /** The rewatch it belongs to. */
  title: string;
  /** The last finished episode, counted from the start of the entry. */
  progress: number;
  /** Still has to be saved on AniList. */
  isWaiting?: boolean;
  /** AniList says Rewatching. */
  isStarted?: boolean;
  /** AniList says Completed again. */
  isFinished?: boolean;
  /** The user stopped, so the entry goes back to Completed without counting. */
  isStopped?: boolean;
  /** Over here, so an entry that still says Rewatching does not start it again. */
  isOver?: boolean;
  /** Rewatches counted on AniList before this one. */
  repeat?: number;
}

export interface UserRewatches {
  /** By `tmdb-tv-<id>`, `tmdb-movie-<id>` or `jf-<id>`. */
  running: Record<string, Rewatch>;
  /** By AniList id. */
  entries: Record<string, RewatchEntry>;
}

const isRecord = (value: unknown): value is Record<string, never> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);

/** What each user is watching again, one file per user. */
export class RewatchStore {
  private readonly dir: string;
  private readonly cache = new Map<string, UserRewatches>();

  constructor(dataDir: string) {
    this.dir = path.join(dataDir, 'rewatches');
  }

  private fileOf(userId: string): string {
    return path.join(this.dir, `${normalizeUserId(userId).replace(/[^\w-]/g, '')}.json`);
  }

  get(userId: string): UserRewatches {
    const key = normalizeUserId(userId);
    let saved = this.cache.get(key);
    if (!saved) {
      const file = readJsonFile(this.fileOf(userId)) as Partial<UserRewatches> | null;
      saved = {
        running: isRecord(file?.running) ? file.running : {},
        entries: isRecord(file?.entries) ? file.entries : {},
      };
      this.cache.set(key, saved);
    }
    return saved;
  }

  /** Changes a copy, so nothing is half changed when it cannot be written. */
  update(userId: string, change: (rewatches: UserRewatches) => void): void {
    const next = structuredClone(this.get(userId));
    change(next);
    writeJsonFile(this.fileOf(userId), next);
    this.cache.set(normalizeUserId(userId), next);
  }

  delete(userId: string): void {
    this.cache.delete(normalizeUserId(userId));
    fs.rmSync(this.fileOf(userId), { force: true });
  }
}
