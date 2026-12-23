import { useCallback, useEffect, useRef, useState } from 'react';
import { AniListMatchQuery, AniListMatchResponse, anilistApi } from '../api/anilistApi';
import { DEFAULT_WATCH_THRESHOLDS } from '../types';
import { NotifyFn } from './useToasts';

interface AniListSyncOptions {
  /** False for titles that are not anime or when AniList is not connected. */
  enabled: boolean;
  query: AniListMatchQuery;
  autoSync: boolean;
  thresholdPct?: number;
  /** How much of the current episode has been watched, in percent. */
  watchedPct: number;
  onNotify: NotifyFn;
}

export function hasReachedThreshold(
  watchedPct: number,
  thresholdPct: number = DEFAULT_WATCH_THRESHOLDS.maxResumePct
): boolean {
  return watchedPct >= thresholdPct;
}

/** States where the server has a saved match and will sync. */
const SYNCS = new Set(['auto', 'confirmed']);
const AUTO_RETRY_COOLDOWN_MS = 30_000;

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
      if (!manual) {
        const blockedUntil = retryAfter.get(key) ?? 0;
        if (nowMs < blockedUntil) return false;
      }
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

/**
 * The AniList entry matched to what is playing, and syncing it once enough is watched.
 * Only saved matches (sure or chosen by the user) are ever synced. The server also enforces this.
 */
export function useAniListSync({
  enabled,
  query,
  autoSync,
  thresholdPct = DEFAULT_WATCH_THRESHOLDS.maxResumePct,
  watchedPct,
  onNotify,
}: AniListSyncOptions) {
  const [match, setMatch] = useState<AniListMatchResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [syncedKey, setSyncedKey] = useState<string | null>(null);
  const requestRef = useRef(0);
  const coordinatorRef = useRef(createScrobbleCoordinator());
  const queryRef = useRef(query);
  queryRef.current = query;

  const { key, episode } = query;
  const episodeKey = `${key}:${episode}`;

  const reload = useCallback(async () => {
    const id = ++requestRef.current;
    setLoading(true);
    setError(null);
    try {
      const next = await anilistApi.getMatch(queryRef.current);
      if (id === requestRef.current) setMatch(next);
    } catch (err) {
      if (id === requestRef.current) {
        setMatch(null);
        setError(err instanceof Error ? err.message : 'AniList is unavailable');
      }
    } finally {
      if (id === requestRef.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!enabled) {
      requestRef.current++;
      coordinatorRef.current.reset();
      setMatch(null);
      return;
    }
    void reload();
  }, [enabled, key, episode, reload]);

  const canSync = enabled && Boolean(match && SYNCS.has(match.state));
  const thresholdReached = hasReachedThreshold(watchedPct, thresholdPct);

  const syncNow = useCallback(
    async (manual: boolean) => {
      const q = queryRef.current;
      const targetKey = `${q.key}:${q.episode}`;
      const coordinator = coordinatorRef.current;
      if (!coordinator.canStart(targetKey, manual, Date.now())) return;
      coordinator.markStart(targetKey);
      setBusy(true);
      try {
        const res = await anilistApi.scrobble({
          key: q.key,
          legacyKey: q.legacyKey,
          episodeNumber: q.episode,
          isMovie: q.isMovie,
          manual,
        });
        coordinator.markSuccess(targetKey);
        setSyncedKey(targetKey);
        if (res.result && (res.result.changed || manual)) {
          onNotify(
            res.result.changed ? 'AniList Updated' : 'AniList Already Up to Date',
            `${res.result.title} · Episode ${res.result.progress}`,
            res.result.changed ? 'success' : 'neutral',
          );
        }
        if (res.result?.changed) void reload();
      } catch (err) {
        coordinator.markFailure(targetKey, Date.now());
        if (manual) {
          onNotify(
            'Could Not Update AniList',
            err instanceof Error ? err.message : 'Could not update AniList',
            'warning',
          );
        }
      } finally {
        coordinator.markDone(targetKey);
        setBusy(false);
      }
    },
    [onNotify, reload],
  );

  useEffect(() => {
    if (!autoSync || !canSync || !thresholdReached || busy || syncedKey === episodeKey) return;
    void syncNow(false);
  }, [autoSync, canSync, thresholdReached, busy, syncedKey, episodeKey, syncNow]);

  const choose = useCallback(
    async (mediaId: number | null) => {
      setBusy(true);
      try {
        await anilistApi.setMatch(queryRef.current, mediaId);
        await reload();
      } catch (err) {
        onNotify(
          'Could Not Save AniList Match',
          err instanceof Error ? err.message : 'AniList is unavailable',
          'warning',
        );
      } finally {
        setBusy(false);
      }
    },
    [onNotify, reload],
  );

  return {
    match,
    loading,
    error,
    busy,
    /** True when the current episode was already sent this session. */
    synced: syncedKey === episodeKey,
    canSync,
    thresholdReached,
    syncNow: () => void syncNow(true),
    choose: (mediaId: number | null) => void choose(mediaId),
    /** Drops the saved choice so the title is matched again. */
    forget: () =>
      void anilistApi
        .removeMatch(queryRef.current.key, queryRef.current.legacyKey)
        .then(reload)
        .catch(() => {}),
    search: (q: string) => anilistApi.search(q).then((r) => r.results),
  };
}
