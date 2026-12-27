import fs from 'node:fs';
import path from 'node:path';
import type { ListEntry } from '../services/anilistLibraryMatch.js';
import { normalizeUserId } from '../utils/userId.js';
import { readJsonFile, writeJsonFile } from './jsonFile.js';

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
  private readonly dir: string;
  private readonly cache = new Map<string, UserHistory>();

  constructor(dataDir: string) {
    this.dir = path.join(dataDir, 'anilist');
  }

  private fileOf(userId: string): string {
    return path.join(this.dir, `${normalizeUserId(userId).replace(/[^\w-]/g, '')}.json`);
  }

  get(userId: string): UserHistory {
    const key = normalizeUserId(userId);
    let history = this.cache.get(key);
    if (!history) {
      const saved = readJsonFile(this.fileOf(userId)) as Partial<UserHistory> | null;
      history = {
        username: saved?.username,
        fetchedAt: saved?.fetchedAt,
        entries: Array.isArray(saved?.entries) ? saved.entries : [],
        marks: saved?.marks && typeof saved.marks === 'object' ? saved.marks : {},
      };
      this.cache.set(key, history);
    }
    return history;
  }

  update(userId: string, patch: Partial<UserHistory>): void {
    const next = { ...this.get(userId), ...patch };
    this.cache.set(normalizeUserId(userId), next);
    writeJsonFile(this.fileOf(userId), next);
  }

  /** Forgets the list, but not what was marked from it. */
  forgetList(userId: string): void {
    const { marks, entries } = this.get(userId);
    if (entries.length > 0) this.update(userId, { username: undefined, fetchedAt: undefined, entries: [], marks });
  }

  delete(userId: string): void {
    this.cache.delete(normalizeUserId(userId));
    fs.rmSync(this.fileOf(userId), { force: true });
  }
}
