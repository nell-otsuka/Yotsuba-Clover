import { UserJsonStore } from './jsonFile.js';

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
  /** For the card of an entry: only these episodes, by `<season>:<episode>`, with their number in it. */
  only?: Record<string, number>;
  /** The key of the series a card belongs to. */
  series?: string;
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
  /** For the card of a movie, whose key does not say so. */
  isMovie?: boolean;
}

export interface UserRewatches {
  /** By `tmdb-tv-<id>`, `tmdb-movie-<id>` or `jf-<id>`, or `al-<id>` for a card. */
  running: Record<string, Rewatch>;
  /** By AniList id. */
  entries: Record<string, RewatchEntry>;
}

const isRecord = (value: unknown): value is Record<string, never> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);

/** What each user is watching again, one file per user. */
export class RewatchStore {
  private readonly files: UserJsonStore<UserRewatches>;

  constructor(dataDir: string) {
    this.files = new UserJsonStore(dataDir, 'rewatches', (raw) => {
      const file = raw as Partial<UserRewatches> | null;
      return {
        running: isRecord(file?.running) ? file.running : {},
        entries: isRecord(file?.entries) ? file.entries : {},
      };
    });
  }

  get(userId: string): UserRewatches {
    return this.files.read(userId);
  }

  /** Changes a copy, so nothing is half changed when it cannot be written. */
  update(userId: string, change: (rewatches: UserRewatches) => void): void {
    const next = structuredClone(this.get(userId));
    change(next);
    this.files.write(userId, next);
  }

  delete(userId: string): void {
    this.files.delete(userId);
  }
}
