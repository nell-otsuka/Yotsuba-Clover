import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AniListEntry,
  AniListMatchQuery,
  AniListMatchResponse,
  AniListMedia,
  anilistApi,
} from '../api/anilistApi';
import { ApiError } from '../api/client';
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
  /** For pages that only show the entry. */
  fromCopy?: boolean;
  onNotify: NotifyFn;
  /** After the user chose another entry. */
  onChanged?: () => void;
  /** Fired once when AniList reports the account is expired or disconnected. */
  onDisconnected?: () => void;
}

export function hasReachedThreshold(
  watchedPct: number,
  thresholdPct: number = DEFAULT_WATCH_THRESHOLDS.maxResumePct
): boolean {
  return watchedPct >= thresholdPct;
}

export function isAniListDisconnectedError(err: unknown): boolean {
  if (!(err instanceof ApiError)) return false;
  if (err.status === 409) return true;
  if (err.status === 401) return /anilist|expired|revoked/i.test(err.message);
  return false;
}

/** Who did not answer, in words for the user. */
export function describeAniListProblem(err: unknown): string {
  // A proxy in front of Yotsuba answers without a reason
  const isAnswer =
    err instanceof ApiError && !/^(Request failed|Yotsuba does not answer)/.test(err.message);
  if (!isAnswer) return 'Yotsuba does not answer';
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

/** States where the server has a saved match and will sync. */
const SYNCS = new Set(['auto', 'confirmed']);
const AUTO_RETRY_COOLDOWN_MS = 30_000;
const RECONNECT_MS = 1000;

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
  fromCopy = false,
  onNotify,
  onChanged,
  onDisconnected,
}: AniListSyncOptions) {
  const [matchEntry, setMatchEntry] = useState<{
    key: string;
    data: AniListMatchResponse;
  } | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [disconnected, setDisconnected] = useState(false);
  const [busy, setBusy] = useState(false);
  const [syncedKey, setSyncedKey] = useState<string | null>(null);
  const requestRef = useRef(0);
  const generationRef = useRef(0);
  const disconnectedNotifiedRef = useRef(false);
  const coordinatorRef = useRef(createScrobbleCoordinator());
  const queryRef = useRef(query);
  queryRef.current = query;
  const onDisconnectedRef = useRef(onDisconnected);
  onDisconnectedRef.current = onDisconnected;
  const onChangedRef = useRef(onChanged);
  onChangedRef.current = onChanged;

  const { key, episode } = query;
  const episodeKey = `${key}:${episode}`;
  const matchEntryRef = useRef(matchEntry);
  matchEntryRef.current = matchEntry;
  const match = matchEntry && matchEntry.key === episodeKey ? matchEntry.data : null;
  const matchMediaId = match?.media?.id ?? null;
  const currentMediaIdRef = useRef<number | null>(matchMediaId);
  currentMediaIdRef.current = matchMediaId;
  const isOneOffRef = useRef(false);
  isOneOffRef.current = query.isMovie || match?.media?.episodes === 1;
  const partKeyRef = useRef<string | undefined>(undefined);
  partKeyRef.current = match?.partKey;
  const currentSyncKey = buildAniListSyncKey(key, episode, matchMediaId);

  const handleDisconnect = useCallback((err: unknown): boolean => {
    if (!isAniListDisconnectedError(err)) return false;
    generationRef.current++;
    requestRef.current++;
    coordinatorRef.current.reset();
    setSyncedKey(null);
    setMatchEntry(null);
    setDisconnected(true);
    setError(err instanceof Error ? err.message : 'AniList is not connected');
    if (!disconnectedNotifiedRef.current) {
      disconnectedNotifiedRef.current = true;
      onDisconnectedRef.current?.();
    }
    return true;
  }, []);

  const reload = useCallback(async () => {
    const q = { ...queryRef.current };
    const targetKey = `${q.key}:${q.episode}`;
    const id = ++requestRef.current;
    setMatchEntry((prev) => (prev && prev.key === targetKey ? prev : null));
    setLoading(true);
    setError(null);
    try {
      const next = await anilistApi.getMatch(q, fromCopy).catch(async (err) => {
        // A phone can lose its connection for a moment
        if (err instanceof ApiError) throw err;
        await new Promise((done) => setTimeout(done, RECONNECT_MS));
        return anilistApi.getMatch(q, fromCopy);
      });
      if (id === requestRef.current) {
        setDisconnected(false);
        setMatchEntry({ key: targetKey, data: next });
      }
    } catch (err) {
      if (id === requestRef.current && !handleDisconnect(err)) {
        setMatchEntry(null);
        setError(describeAniListProblem(err));
      }
    } finally {
      if (id === requestRef.current) setLoading(false);
    }
  }, [handleDisconnect, fromCopy]);

  useEffect(() => {
    if (!enabled) {
      generationRef.current++;
      requestRef.current++;
      coordinatorRef.current.reset();
      disconnectedNotifiedRef.current = false;
      setDisconnected(false);
      setSyncedKey(null);
      setMatchEntry(null);
      setError(null);
      return;
    }
    void reload();
  }, [enabled, key, episode, reload]);

  const canSync =
    enabled && !disconnected && Boolean(match && matchMediaId && SYNCS.has(match.state));
  const thresholdReached = hasReachedThreshold(watchedPct, thresholdPct);

  const syncNow = useCallback(
    async (manual: boolean) => {
      const q = queryRef.current;
      const targetKey = buildAniListSyncKey(q.key, q.episode, currentMediaIdRef.current);
      if (!targetKey) return;
      const coordinator = coordinatorRef.current;
      if (!coordinator.canStart(targetKey, manual, Date.now())) return;
      const gen = generationRef.current;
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
        if (gen !== generationRef.current) return;
        if (res.skipped) {
          coordinator.markFailure(targetKey, Date.now());
          return;
        }
        coordinator.markSuccess(targetKey);
        setSyncedKey(targetKey);
        if (res.result && (res.result.changed || manual)) {
          onNotify(
            res.result.changed ? 'AniList Updated' : 'AniList Already Up to Date',
            isOneOffRef.current
              ? res.result.title
              : `Episode ${res.result.progress} of ${res.result.title}`,
            res.result.changed ? 'success' : 'neutral'
          );
        }
        if (res.result?.changed) void reload();
      } catch (err) {
        if (gen !== generationRef.current) return;
        if (handleDisconnect(err)) return;
        coordinator.markFailure(targetKey, Date.now());
        if (manual) {
          onNotify(
            'Could Not Update AniList',
            err instanceof Error ? err.message : 'AniList does not answer',
            'warning'
          );
        }
      } finally {
        coordinator.markDone(targetKey);
        if (gen === generationRef.current) setBusy(false);
      }
    },
    [handleDisconnect, onNotify, reload]
  );

  useEffect(() => {
    if (
      !autoSync ||
      !canSync ||
      !thresholdReached ||
      busy ||
      !currentSyncKey ||
      syncedKey === currentSyncKey
    ) {
      return;
    }
    void syncNow(false);
  }, [autoSync, canSync, thresholdReached, busy, currentSyncKey, syncedKey, syncNow]);

  const choose = useCallback(
    async (mediaId: number | null) => {
      const partKey = partKeyRef.current;
      generationRef.current++;
      requestRef.current++;
      coordinatorRef.current.reset();
      const before = matchEntryRef.current;
      setSyncedKey(null);
      setMatchEntry(null);
      setBusy(true);
      try {
        await anilistApi.setMatch(queryRef.current, mediaId, partKey);
        onChangedRef.current?.();
        await reload();
      } catch (err) {
        if (!handleDisconnect(err)) {
          setMatchEntry(before);
          onNotify(
            'Could Not Save AniList Entry',
            err instanceof Error ? err.message : 'AniList does not answer',
            'warning'
          );
        }
      } finally {
        setBusy(false);
      }
    },
    [handleDisconnect, onNotify, reload]
  );

  const forget = useCallback(() => {
    const { key: firstKey, legacyKey } = queryRef.current;
    const partKey = partKeyRef.current ?? firstKey;
    generationRef.current++;
    requestRef.current++;
    coordinatorRef.current.reset();
    const before = matchEntryRef.current;
    setSyncedKey(null);
    setMatchEntry(null);
    void anilistApi
      .removeMatch(partKey, partKey === firstKey ? legacyKey : undefined)
      .then(() => {
        onChangedRef.current?.();
        return reload();
      })
      .catch((err) => {
        if (handleDisconnect(err)) return;
        setMatchEntry(before);
        onNotify(
          'Could Not Change AniList Entry',
          err instanceof Error ? err.message : 'AniList does not answer',
          'warning'
        );
      });
  }, [handleDisconnect, onNotify, reload]);

  /** Shows an entry that was changed somewhere else on the page. */
  const showEntry = useCallback((media: AniListMedia, entry: AniListEntry | null) => {
    setMatchEntry((prev) =>
      prev?.data.media?.id === media.id ? { ...prev, data: { ...prev.data, media, entry } } : prev
    );
  }, []);

  const search = useCallback(
    async (q: string) => {
      try {
        return (await anilistApi.search(q)).results;
      } catch (err) {
        handleDisconnect(err);
        throw err;
      }
    },
    [handleDisconnect]
  );

  return {
    match,
    loading,
    error,
    disconnected,
    busy,
    /** True when the current episode was already sent this session. */
    synced: Boolean(currentSyncKey && syncedKey === currentSyncKey),
    canSync,
    thresholdReached,
    reload: () => void reload(),
    syncNow: () => void syncNow(true),
    choose: (mediaId: number | null) => void choose(mediaId),
    /** Drops the saved choice so the title is matched again. */
    forget,
    showEntry,
    search,
  };
}
