import { useCallback, useRef, useState } from 'react';
import type { AniListEntry, AniListMatchQuery, AniListMedia } from '../api/anilistApi';
import { anilistApi } from '../api/anilistApi';
import { DEFAULT_WATCH_THRESHOLDS } from '../types';
import {
  useAniListAutoSync,
  useAniListMatchLoader,
  useAniListMatchMutations,
  useAniListSyncRefs,
} from './useAniListMatchOps';
import type { MatchEntryState } from './useAniListSyncHelpers';
import {
  ANILIST_SYNC_STATES,
  buildAniListSyncKey,
  createScrobbleCoordinator,
  describeAniListProblem,
  hasReachedThreshold,
  isAniListDisconnectedError,
} from './useAniListSyncHelpers';
import type { NotifyFn } from './useToasts';

export {
  buildAniListSyncKey,
  createScrobbleCoordinator,
  describeAniListProblem,
  hasReachedThreshold,
  isAniListDisconnectedError,
};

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

/**
 * The AniList entry matched to what is playing, and syncing it once enough is watched.
 * Only saved matches (sure or chosen by the user) are ever synced. The server also enforces this.
 */
export function useAniListSync(options: AniListSyncOptions) {
  const { enabled, query, autoSync, thresholdPct = DEFAULT_WATCH_THRESHOLDS.maxResumePct, watchedPct, fromCopy = false, onNotify } = options;
  const [matchEntry, setMatchEntry] = useState<MatchEntryState | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [disconnected, setDisconnected] = useState(false);
  const [busy, setBusy] = useState(false);
  const [syncedKey, setSyncedKey] = useState<string | null>(null);

  const { key, episode } = query;
  const episodeKey = `${key}:${episode}`;
  const matchEntryRef = useRef(matchEntry);
  matchEntryRef.current = matchEntry;
  const match = matchEntry && matchEntry.key === episodeKey ? matchEntry.data : null;
  const matchMediaId = match?.media?.id ?? null;
  const currentSyncKey = buildAniListSyncKey(key, episode, matchMediaId);
  const refs = useAniListSyncRefs(options, match);
  const { handleDisconnect, reload } = useAniListMatchLoader({
    refs, fromCopy, setMatchEntry, setLoading, setError, setDisconnected, setSyncedKey, setBusy,
  });

  const canSync = enabled && !disconnected && Boolean(match && matchMediaId && ANILIST_SYNC_STATES.has(match.state));
  const thresholdReached = hasReachedThreshold(watchedPct, thresholdPct);

  const { syncNow } = useAniListAutoSync({
    enabled, key, episode, autoSync, canSync, thresholdReached, busy, currentSyncKey, syncedKey,
    refs, setDisconnected, setSyncedKey, setMatchEntry, setLoading, setError, setBusy, handleDisconnect, onNotify, reload,
  });

  const { choose, forget } = useAniListMatchMutations({
    refs, matchEntryRef, setMatchEntry, setSyncedKey, setLoading, setBusy, handleDisconnect, onNotify, reload,
  });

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
    match, loading, error, disconnected, busy,
    /** True when the current episode was already sent this session. */
    synced: Boolean(currentSyncKey && syncedKey === currentSyncKey),
    canSync, thresholdReached,
    reload: () => void reload(),
    syncNow: () => void syncNow(true),
    choose: (mediaId: number | null) => void choose(mediaId),
    /** Drops the saved choice so the title is matched again. */
    forget, showEntry, search,
  };
}
