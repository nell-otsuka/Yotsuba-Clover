import type { Dispatch, MutableRefObject, SetStateAction } from 'react';
import { useCallback, useEffect, useMemo, useRef } from 'react';
import type { AniListMatchQuery } from '../api/anilistApi';
import { anilistApi } from '../api/anilistApi';
import type { MatchEntryState } from './useAniListSyncHelpers';
import {
  createScrobbleCoordinator,
  describeAniListProblem,
  fetchAniListMatchWithRetry,
  isAniListDisconnectedError,
  runAniListScrobble,
} from './useAniListSyncHelpers';
import type { NotifyFn } from './useToasts';

export interface AniListSyncRefsInput {
  query: AniListMatchQuery;
  onChanged?: () => void;
  onDisconnected?: () => void;
}

export function useAniListSyncRefs(
  input: AniListSyncRefsInput,
  match: MatchEntryState['data'] | null
) {
  const requestRef = useRef(0);
  const generationRef = useRef(0);
  const disconnectedNotifiedRef = useRef(false);
  const coordinatorRef = useRef(createScrobbleCoordinator());
  const queryRef = useRef(input.query);
  queryRef.current = input.query;
  const onDisconnectedRef = useRef(input.onDisconnected);
  onDisconnectedRef.current = input.onDisconnected;
  const onChangedRef = useRef(input.onChanged);
  onChangedRef.current = input.onChanged;
  const currentMediaIdRef = useRef<number | null>(null);
  currentMediaIdRef.current = match?.media?.id ?? null;
  const isOneOffRef = useRef(false);
  isOneOffRef.current = input.query.isMovie || match?.media?.episodes === 1;
  const partKeyRef = useRef<string | undefined>(undefined);
  partKeyRef.current = match?.partKey;
  return useMemo(
    () => ({
      requestRef,
      generationRef,
      disconnectedNotifiedRef,
      coordinatorRef,
      queryRef,
      onDisconnectedRef,
      onChangedRef,
      currentMediaIdRef,
      isOneOffRef,
      partKeyRef,
    }),
    []
  );
}

export type AniListSyncRefs = ReturnType<typeof useAniListSyncRefs>;

export interface AniListMatchMutationsOptions {
  refs: AniListSyncRefs;
  matchEntryRef: MutableRefObject<MatchEntryState | null>;
  setMatchEntry: Dispatch<SetStateAction<MatchEntryState | null>>;
  setSyncedKey: Dispatch<SetStateAction<string | null>>;
  setLoading: Dispatch<SetStateAction<boolean>>;
  setBusy: Dispatch<SetStateAction<boolean>>;
  handleDisconnect: (err: unknown) => boolean;
  onNotify: NotifyFn;
  reload: () => Promise<void>;
}

export function useAniListMatchMutations({
  refs,
  matchEntryRef,
  setMatchEntry,
  setSyncedKey,
  setLoading,
  setBusy,
  handleDisconnect,
  onNotify,
  reload,
}: AniListMatchMutationsOptions) {
  /** Saves a change and reads the entry again, unless something newer took its place meanwhile. */
  const change = useCallback(
    async (failTitle: string, save: () => Promise<unknown>) => {
      const generation = ++refs.generationRef.current;
      refs.requestRef.current++;
      refs.coordinatorRef.current.reset();
      const before = matchEntryRef.current;
      setSyncedKey(null);
      setMatchEntry(null);
      setLoading(false);
      setBusy(true);
      const isCurrent = () => generation === refs.generationRef.current;
      try {
        await save();
        if (!isCurrent()) return;
        refs.onChangedRef.current?.();
        await reload();
      } catch (err) {
        if (!isCurrent() || handleDisconnect(err)) return;
        const { key, episode } = refs.queryRef.current;
        if (before?.key === `${key}:${episode}`) setMatchEntry(before);
        // Another episode is shown by now, and its entry was not read yet
        else void reload();
        onNotify(failTitle, err instanceof Error ? err.message : 'AniList does not answer', 'warning');
      } finally {
        if (isCurrent()) setBusy(false);
      }
    },
    [refs, matchEntryRef, setSyncedKey, setMatchEntry, setLoading, setBusy, handleDisconnect, onNotify, reload]
  );

  const choose = useCallback(
    (mediaId: number | null) =>
      change('Could Not Save AniList Entry', () =>
        anilistApi.setMatch(refs.queryRef.current, mediaId, refs.partKeyRef.current)
      ),
    [refs, change]
  );

  const forget = useCallback(() => {
    const { key: firstKey, legacyKey } = refs.queryRef.current;
    const partKey = refs.partKeyRef.current ?? firstKey;
    void change('Could Not Change AniList Entry', () =>
      anilistApi.removeMatch(partKey, partKey === firstKey ? legacyKey : undefined)
    );
  }, [refs, change]);

  return { choose, forget };
}

interface AniListMatchLoaderOptions {
  refs: AniListSyncRefs;
  fromCopy: boolean;
  setMatchEntry: Dispatch<SetStateAction<MatchEntryState | null>>;
  setLoading: Dispatch<SetStateAction<boolean>>;
  setError: Dispatch<SetStateAction<string | null>>;
  setDisconnected: Dispatch<SetStateAction<boolean>>;
  setSyncedKey: Dispatch<SetStateAction<string | null>>;
  setBusy: Dispatch<SetStateAction<boolean>>;
}

export function useAniListMatchLoader({
  refs,
  fromCopy,
  setMatchEntry,
  setLoading,
  setError,
  setDisconnected,
  setSyncedKey,
  setBusy,
}: AniListMatchLoaderOptions) {
  const handleDisconnect = useCallback(
    (err: unknown): boolean => {
      if (!isAniListDisconnectedError(err)) return false;
      refs.generationRef.current++;
      refs.requestRef.current++;
      refs.coordinatorRef.current.reset();
      setSyncedKey(null);
      setMatchEntry(null);
      setLoading(false);
      setBusy(false);
      setDisconnected(true);
      setError(err instanceof Error ? err.message : 'AniList is not connected');
      if (!refs.disconnectedNotifiedRef.current) {
        refs.disconnectedNotifiedRef.current = true;
        refs.onDisconnectedRef.current?.();
      }
      return true;
    },
    [refs, setSyncedKey, setMatchEntry, setLoading, setBusy, setDisconnected, setError]
  );

  const reload = useCallback(async () => {
    const q = { ...refs.queryRef.current };
    const targetKey = `${q.key}:${q.episode}`;
    const id = ++refs.requestRef.current;
    setMatchEntry((prev) => (prev && prev.key === targetKey ? prev : null));
    setLoading(true);
    setError(null);
    try {
      const next = await fetchAniListMatchWithRetry(q, fromCopy);
      if (id === refs.requestRef.current) {
        setDisconnected(false);
        setMatchEntry({ key: targetKey, data: next });
      }
    } catch (err) {
      if (id === refs.requestRef.current && !handleDisconnect(err)) {
        setMatchEntry(null);
        setError(describeAniListProblem(err));
      }
    } finally {
      if (id === refs.requestRef.current) setLoading(false);
    }
  }, [refs, fromCopy, handleDisconnect, setMatchEntry, setLoading, setError, setDisconnected]);

  return { handleDisconnect, reload };
}

interface AniListAutoSyncOptions {
  enabled: boolean;
  key: string;
  episode: number;
  autoSync: boolean;
  canSync: boolean;
  thresholdReached: boolean;
  busy: boolean;
  currentSyncKey: string | null;
  syncedKey: string | null;
  refs: AniListSyncRefs;
  setDisconnected: Dispatch<SetStateAction<boolean>>;
  setSyncedKey: Dispatch<SetStateAction<string | null>>;
  setMatchEntry: Dispatch<SetStateAction<MatchEntryState | null>>;
  setLoading: Dispatch<SetStateAction<boolean>>;
  setError: Dispatch<SetStateAction<string | null>>;
  setBusy: Dispatch<SetStateAction<boolean>>;
  handleDisconnect: (err: unknown) => boolean;
  onNotify: NotifyFn;
  reload: () => Promise<void>;
}

export function useAniListAutoSync(opts: AniListAutoSyncOptions) {
  const {
    enabled, key, episode, autoSync, canSync, thresholdReached, busy, currentSyncKey, syncedKey,
    refs, setDisconnected, setSyncedKey, setMatchEntry, setLoading, setError, setBusy, handleDisconnect, onNotify, reload,
  } = opts;

  useEffect(() => {
    if (!enabled) {
      refs.generationRef.current++;
      refs.requestRef.current++;
      refs.coordinatorRef.current.reset();
      refs.disconnectedNotifiedRef.current = false;
      setDisconnected(false);
      setSyncedKey(null);
      setMatchEntry(null);
      setLoading(false);
      setBusy(false);
      setError(null);
      return;
    }
    void reload();
  }, [enabled, key, episode, reload, refs, setDisconnected, setSyncedKey, setMatchEntry, setLoading, setBusy, setError]);

  const syncNow = useCallback(
    (manual: boolean) =>
      runAniListScrobble({
        query: refs.queryRef.current,
        mediaId: refs.currentMediaIdRef.current,
        manual,
        isOneOff: refs.isOneOffRef.current,
        coordinator: refs.coordinatorRef.current,
        getGeneration: () => refs.generationRef.current,
        setBusy,
        setSyncedKey,
        handleDisconnect,
        onNotify,
        reload,
      }),
    [refs, setBusy, setSyncedKey, handleDisconnect, onNotify, reload]
  );

  useEffect(() => {
    if (autoSync && canSync && thresholdReached && !busy && currentSyncKey && syncedKey !== currentSyncKey) {
      void syncNow(false);
    }
  }, [autoSync, canSync, thresholdReached, busy, currentSyncKey, syncedKey, syncNow]);

  return { syncNow };
}
