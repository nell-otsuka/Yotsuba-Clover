import type { RewatchStore } from '../store/rewatchStore.js';
import type { UserProfileStore } from '../store/userProfileStore.js';
import type { WaitingSave, WaitingSaveStore } from '../store/waitingSaveStore.js';
import { normalizeUserId } from '../utils/userId.js';
import { matchOfCard } from './anilistCards.js';
import type { AniListClient, AniListScrobbleResult } from './anilistClient.js';
import type { AniListHistory } from './anilistHistory.js';
import { AniListApiError } from './anilistRequest.js';

const FIRST_RETRY_MS = 60_000;
const LAST_RETRY_MS = 30 * 60_000;
/** These get better by themselves, or when the user connects AniList again. */
const PASSING = new Set([401, 403, 408, 429]);

export interface WatchedSaveResult extends AniListScrobbleResult {
  /** AniList did not answer. The episode is kept here and sent later. */
  isKept?: boolean;
}

interface WatchedSavesDeps {
  anilist: Pick<AniListClient, 'saveWatched'>;
  profiles: Pick<UserProfileStore, 'getPrefs' | 'getAniListMatches'>;
  history: Pick<AniListHistory, 'noteSaved'>;
  store: WaitingSaveStore;
  rewatches: Pick<RewatchStore, 'get'>;
}

const statusOf = (err: unknown) => (err instanceof AniListApiError ? err.status : undefined);

function isPassing(err: unknown): boolean {
  if (!(err instanceof AniListApiError)) return false;
  return !err.status || err.status >= 500 || PASSING.has(err.status);
}

/** Saves watched episodes on AniList. What it does not take now is sent when it answers again. */
export class WatchedSaves {
  private readonly sending = new Set<string>();
  private timer: NodeJS.Timeout | null = null;
  private retryMs = FIRST_RETRY_MS;

  constructor(private readonly deps: WatchedSavesDeps) {
    // From before the last restart
    if (deps.store.list().length > 0) this.sendLater();
  }

  async save(
    userId: string,
    mediaId: number,
    { episode, isMovie, card }: Pick<WaitingSave, 'episode' | 'isMovie' | 'card'>
  ): Promise<WatchedSaveResult> {
    const { store, profiles } = this.deps;
    const username = profiles.getPrefs(userId).anilistUsername;
    // Kept first, so a restart in the middle loses nothing
    store.keep(userId, mediaId, { episode, isMovie, username, ...(card ? { card } : {}) });
    try {
      const result = await this.send(userId, mediaId, { episode, isMovie });
      this.retryMs = FIRST_RETRY_MS;
      if (store.list().length > 0) this.sendLater();
      return result;
    } catch (err) {
      if (isPassing(err)) this.sendLater();
      if (!isPassing(err) || statusOf(err) === 401) throw err;
      return { mediaId, title: '', progress: episode, status: null, changed: false, isKept: true };
    }
  }

  /** After the user set the entry by hand, which counts more than what was watched before. */
  forget(userId: string, mediaId: number): void {
    this.deps.store.drop(userId, mediaId);
  }

  /** After AniList was connected again. */
  sendNow(): void {
    this.sendWaiting().catch((err) => console.warn('[anilist] could not send what waits:', err));
  }

  /** Sends everything that waits. */
  async sendWaiting(): Promise<void> {
    const { store, profiles } = this.deps;
    for (const { userId, mediaId, save } of store.list()) {
      const { anilistConnected, anilistToken, anilistUsername } = profiles.getPrefs(userId);
      if (!anilistConnected || !anilistToken || this.sending.has(this.keyOf(userId, mediaId))) continue;
      if (anilistUsername !== save.username || !this.isWanted(userId, mediaId, save.card)) {
        store.drop(userId, mediaId);
        continue;
      }
      try {
        await this.send(userId, mediaId, save);
        this.retryMs = FIRST_RETRY_MS;
      } catch (err) {
        console.warn('[anilist] a watched episode still waits:', err instanceof Error ? err.message : err);
        // Nobody else gets an answer either
        if ([429, 504].includes(statusOf(err) ?? 0)) break;
      }
    }
    if (store.list().length > 0) this.sendLater();
  }

  /** While it waits, the user can choose another entry or none, or start over. */
  private isWanted(userId: string, mediaId: number, card?: number): boolean {
    const again = this.deps.rewatches.get(userId).entries[mediaId];
    if (again && !again.isOver) return false;
    const matches = this.deps.profiles.getAniListMatches(userId);
    if (card) return matchOfCard(matches, card).mediaId === mediaId;
    return Object.values(matches).some((match) => match.mediaId === mediaId);
  }

  private keyOf(userId: string, mediaId: number): string {
    return `${normalizeUserId(userId)}:${mediaId}`;
  }

  private async send(
    userId: string,
    mediaId: number,
    { episode, isMovie }: Pick<WaitingSave, 'episode' | 'isMovie'>
  ): Promise<AniListScrobbleResult> {
    const { anilist, profiles, history, store } = this.deps;
    const key = this.keyOf(userId, mediaId);
    this.sending.add(key);
    try {
      const token = profiles.getPrefs(userId).anilistToken ?? '';
      const result = await anilist.saveWatched(token, mediaId, { episode, isMovie });
      store.drop(userId, mediaId, episode);
      history.noteSaved(userId, mediaId, result);
      return result;
    } catch (err) {
      if (!isPassing(err)) store.drop(userId, mediaId, episode);
      throw err;
    } finally {
      this.sending.delete(key);
    }
  }

  private sendLater(): void {
    if (this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.sendNow();
    }, this.retryMs);
    this.timer.unref();
    this.retryMs = Math.min(this.retryMs * 2, LAST_RETRY_MS);
  }
}
