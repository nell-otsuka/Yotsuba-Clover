import path from 'node:path';
import { normalizeUserId } from '../utils/userId.js';
import { readJsonFile, writeJsonFile } from './jsonFile.js';

/** A watched episode that AniList has not heard of yet. */
export interface WaitingSave {
  /** Counted from the start of the entry. Movies count as 1. */
  episode: number;
  isMovie: boolean;
  /** The AniList account it is for. */
  username?: string;
  /** The entry whose card it was watched on. */
  card?: number;
}

/** By user, then by AniList id. */
type Waiting = Record<string, Record<string, WaitingSave>>;

export class WaitingSaveStore {
  private readonly filePath: string;
  private waiting: Waiting;

  constructor(dataDir: string) {
    this.filePath = path.join(dataDir, 'anilist-waiting.json');
    this.waiting = (readJsonFile(this.filePath) as Waiting | null) ?? {};
  }

  list(): { userId: string; mediaId: number; save: WaitingSave }[] {
    return Object.entries(this.waiting).flatMap(([userId, saves]) =>
      Object.entries(saves).map(([id, save]) => ({ userId, mediaId: Number(id), save }))
    );
  }

  /** Only the last episode counts, since it stands for all before it. */
  keep(userId: string, mediaId: number, save: WaitingSave): void {
    const own = this.waiting[normalizeUserId(userId)] ?? {};
    const known = own[mediaId];
    const isSameAccount = known?.username === save.username;
    if (known && isSameAccount && known.episode >= save.episode) return;
    this.write(userId, { ...own, [mediaId]: save });
  }

  /** `upTo` keeps an episode that was watched in the meantime. */
  drop(userId: string, mediaId: number, upTo = Infinity): void {
    const { [mediaId]: known, ...rest } = this.waiting[normalizeUserId(userId)] ?? {};
    if (known && known.episode <= upTo) this.write(userId, rest);
  }

  delete(userId: string): void {
    if (this.waiting[normalizeUserId(userId)]) this.write(userId, {});
  }

  private write(userId: string, saves: Record<string, WaitingSave>): void {
    const { [normalizeUserId(userId)]: _, ...next } = this.waiting;
    if (Object.keys(saves).length > 0) next[normalizeUserId(userId)] = saves;
    writeJsonFile(this.filePath, next);
    this.waiting = next;
  }
}
