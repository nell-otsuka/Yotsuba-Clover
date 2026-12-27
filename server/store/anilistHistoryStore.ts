import type { ListEntry } from '../services/anilistLibraryMatch.js';
import { UserJsonStore } from './jsonFile.js';

/** An episode or movie that was marked as seen because of AniList. */
export interface HistoryMark {
  mediaId: number;
  /** The date it got, to tell it from something that was played here later. */
  at: string;
  /** The user marked it as not watched, so it is not marked again. */
  isUnseen?: boolean;
}

export interface UserHistory {
  /** Whose list this is a copy of. */
  username?: string;
  fetchedAt?: string;
  entries: ListEntry[];
  /** By Jellyfin item id. */
  marks: Record<string, HistoryMark>;
}

/** A copy of each user's AniList list and what was marked from it, one file per user. */
export class AniListHistoryStore {
  private readonly files: UserJsonStore<UserHistory>;

  constructor(dataDir: string) {
    this.files = new UserJsonStore(dataDir, 'anilist', (raw) => {
      const saved = raw as Partial<UserHistory> | null;
      return {
        username: saved?.username,
        fetchedAt: saved?.fetchedAt,
        entries: Array.isArray(saved?.entries) ? saved.entries : [],
        marks: saved?.marks && typeof saved.marks === 'object' ? saved.marks : {},
      };
    });
  }

  get(userId: string): UserHistory {
    return this.files.read(userId);
  }

  update(userId: string, patch: Partial<UserHistory>): void {
    const next = { ...this.get(userId), ...patch };
    this.files.write(userId, next);
  }

  /** Forgets the list, but not what was marked from it. */
  forgetList(userId: string): void {
    const { marks, entries } = this.get(userId);
    if (entries.length > 0) this.update(userId, { username: undefined, fetchedAt: undefined, entries: [], marks });
  }

  delete(userId: string): void {
    this.files.delete(userId);
  }
}
