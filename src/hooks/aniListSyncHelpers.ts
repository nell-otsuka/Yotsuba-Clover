import type {
  AniListMatchQuery,
  AniListMatchResponse,
  AniListScrobbleResponse,
} from '../api/anilistApi';
import { anilistApi } from '../api/anilistApi';
import { ApiError, NO_ANSWER } from '../api/client';
import { DEFAULT_WATCH_THRESHOLDS } from '../types';
import type { NotifyFn } from './useToasts';

/** States where the server has a saved match and will sync. */
export const ANILIST_SYNC_STATES = new Set(['auto', 'confirmed']);
const AUTO_RETRY_COOLDOWN_MS = 30_000;
const RECONNECT_MS = 1000;

export function hasReachedThreshold(
  watchedPct: number,
  thresholdPct: number = DEFAULT_WATCH_THRESHOLDS.maxResumePct
): boolean {
  return watchedPct >= thresholdPct;
}

export function isAniListDisconnectedError(err: unknown): boolean {
  if (!(err instanceof ApiError)) return false;
  return err.status === 409 || err.tokenExpired;
}

/** Who did not answer, in words for the user. */
export function describeAniListProblem(err: unknown): string {
  // A proxy in front of Yotsuba answers without a reason
  const isAnswer = err instanceof ApiError && !err.message.startsWith(NO_ANSWER);
  if (!isAnswer) return NO_ANSWER;
  if (err.status === 429) return 'AniList is busy. Try again in a minute.';
  return err.status === 502 ? 'AniList does not answer' : 'AniList could not be loaded. Try again.';
}

export function buildAniListSyncKey(
  key: string,
  episode: number,
  mediaId?: number | null
): string | null {
  if (!mediaId) return null;
  return `${key}:${episode}:${mediaId}`;
}

/**
 * Coordinates AniList scrobble deduping so concurrent calls share one request while
 * failed attempts leave `synced` false and allow immediate manual retry or later auto retry.
 */
export function createScrobbleCoordinator() {
  let inFlightKey: string | null = null;
  let retryAfter = new Map<string, number>();

  return {
    canStart(key: string, manual: boolean, nowMs: number): boolean {
      if (inFlightKey === key) return false;
      if (!manual && nowMs < (retryAfter.get(key) ?? 0)) return false;
      return true;
    },
    markStart(key: string) {
      inFlightKey = key;
    },
    markSuccess(key: string) {
      retryAfter.delete(key);
    },
    markFailure(key: string, nowMs: number) {
      retryAfter.set(key, nowMs + AUTO_RETRY_COOLDOWN_MS);
    },
    markDone(key: string) {
      if (inFlightKey === key) inFlightKey = null;
    },
    reset() {
      inFlightKey = null;
      retryAfter = new Map<string, number>();
    },
  };
}

export type ScrobbleCoordinator = ReturnType<typeof createScrobbleCoordinator>;

export interface MatchEntryState {
  key: string;
  data: AniListMatchResponse;
}

export function fetchAniListMatchWithRetry(
  query: AniListMatchQuery,
  fromCopy: boolean
): Promise<AniListMatchResponse> {
  return anilistApi.getMatch(query, fromCopy).catch(async (err) => {
    // A phone can lose its connection for a moment
    if (err instanceof ApiError) throw err;
    await new Promise((done) => setTimeout(done, RECONNECT_MS));
    return anilistApi.getMatch(query, fromCopy);
  });
}

function notifyScrobbleResult(
  result: NonNullable<AniListScrobbleResponse['result']>,
  manual: boolean,
  isOneOff: boolean,
  onNotify: NotifyFn
) {
  if (result.isKept) {
    onNotify('AniList Does Not Answer', 'What you watched is sent later', 'neutral');
    return;
  }
  if (!result.changed && !manual) return;
  const heading = result.changed ? 'AniList Updated' : 'AniList Already Up to Date';
  const body = isOneOff ? result.title : `Episode ${result.progress} of ${result.title}`;
  onNotify(heading, body, result.changed ? 'success' : 'neutral');
}

export interface RunScrobbleArgs {
  query: AniListMatchQuery;
  mediaId: number | null;
  manual: boolean;
  isOneOff: boolean;
  coordinator: ScrobbleCoordinator;
  getGeneration: () => number;
  setBusy: (busy: boolean) => void;
  setSyncedKey: (key: string | null) => void;
  handleDisconnect: (err: unknown) => boolean;
  onNotify: NotifyFn;
  reload: () => Promise<void>;
}

export async function runAniListScrobble(args: RunScrobbleArgs): Promise<void> {
  const targetKey = buildAniListSyncKey(args.query.key, args.query.episode, args.mediaId);
  if (!targetKey || !args.coordinator.canStart(targetKey, args.manual, Date.now())) return;
  const gen = args.getGeneration();
  args.coordinator.markStart(targetKey);
  args.setBusy(true);
  try {
    const res = await anilistApi.scrobble({
      key: args.query.key,
      legacyKey: args.query.legacyKey,
      episodeNumber: args.query.episode,
      isMovie: args.query.isMovie,
      manual: args.manual,
    });
    if (gen !== args.getGeneration()) return;
    if (res.skipped) {
      args.coordinator.markFailure(targetKey, Date.now());
      return;
    }
    args.coordinator.markSuccess(targetKey);
    args.setSyncedKey(targetKey);
    if (res.result) notifyScrobbleResult(res.result, args.manual, args.isOneOff, args.onNotify);
    if (res.result?.changed) void args.reload();
  } catch (err) {
    if (gen !== args.getGeneration() || args.handleDisconnect(err)) return;
    args.coordinator.markFailure(targetKey, Date.now());
    if (args.manual) {
      args.onNotify(
        'Could Not Update AniList',
        err instanceof Error ? err.message : 'AniList does not answer',
        'warning'
      );
    }
  } finally {
    args.coordinator.markDone(targetKey);
    if (gen === args.getGeneration()) args.setBusy(false);
  }
}
