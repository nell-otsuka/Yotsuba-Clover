import type { Dispatch, MutableRefObject, SetStateAction } from 'react';
import { useEffect, useRef } from 'react';
import { scheduleApi } from '../api/arrApi';
import { ApiError, NO_ANSWER } from '../api/client';
import { libraryApi } from '../api/libraryApi';
import type { MediaItem, ScheduleEvent, ScheduleState } from '../types';
import { pickWatchFields } from '../utils/watchProgress';
import type { WatchSaveGuard } from '../utils/watchSaveGuard';
import type { NotifyFn } from './useToasts';

export const LIBRARY_RETRY_MS = 5_000;
/** While the app stays open, others add and watch things. */
const KEEP_FRESH_MS = 10 * 60_000;
const RETURN_AFTER_MS = 60_000;

/** True when the media server gave no answer, which says nothing about what is installed. */
export function isNoAnswer(err: unknown): boolean {
  return !(err instanceof ApiError) || err.status >= 500;
}

function resolveJoined(old: MediaItem, fresh: MediaItem): MediaItem['joined'] {
  if (fresh.joined) return fresh.joined;
  // Keep an AniList card's loaded numbering when a list refresh lacks it
  return fresh.seasonsCount === undefined || fresh.entryId ? old.joined : undefined;
}

export function mergeRefreshedItem(
  old: MediaItem,
  fresh: MediaItem,
  keepLocalWatch: boolean
): MediaItem {
  return {
    ...fresh,
    isDetailLoaded: old.isDetailLoaded,
    episodes: fresh.episodes && fresh.episodes.length > 0 ? fresh.episodes : old.episodes,
    seasons: fresh.seasons ?? old.seasons,
    seasonsCount: fresh.seasonsCount ?? old.seasonsCount,
    joined: resolveJoined(old, fresh),
    hasSpecials: fresh.hasSpecials ?? old.hasSpecials,
    episodesCount: fresh.episodesCount ?? old.episodesCount,
    releaseDate: fresh.releaseDate || old.releaseDate,
    releaseStatus: fresh.releaseStatus || old.releaseStatus,
    studio: fresh.studio || old.studio,
    studios: fresh.studios && fresh.studios.length > 0 ? fresh.studios : old.studios,
    cast: fresh.cast.length > 0 ? fresh.cast : old.cast,
    // Progress saved after this reload started is newer than what it brought
    ...(keepLocalWatch ? pickWatchFields(old) : {}),
  };
}

export function createSessionRequestTracker() {
  let sessionSeq = 0;
  let requestSeq = 0;
  return {
    getSession() {
      return sessionSeq;
    },
    bumpSession() {
      sessionSeq += 1;
      requestSeq += 1;
    },
    start() {
      const s = sessionSeq;
      const r = ++requestSeq;
      return () => s === sessionSeq && r === requestSeq;
    },
  };
}

export function createPerTitleSeqTracker() {
  const seqByTitle = new Map<string, number>();
  return {
    start(id: string) {
      const seq = (seqByTitle.get(id) ?? 0) + 1;
      seqByTitle.set(id, seq);
      return () => seqByTitle.get(id) === seq;
    },
    clear() {
      seqByTitle.clear();
    },
  };
}

export type SessionRequestTracker = ReturnType<typeof createSessionRequestTracker>;
export type PerTitleSeqTracker = ReturnType<typeof createPerTitleSeqTracker>;

export interface LoadLibraryItemsDeps {
  userId: string | null;
  libraryReqRef: MutableRefObject<SessionRequestTracker>;
  watchGuardRef: MutableRefObject<WatchSaveGuard>;
  libraryRetryRef: MutableRefObject<ReturnType<typeof setTimeout> | null>;
  loadedAtRef: MutableRefObject<number>;
  refreshLibraryRef: MutableRefObject<() => Promise<unknown>>;
  setItems: Dispatch<SetStateAction<MediaItem[]>>;
  setSchedule: Dispatch<SetStateAction<ScheduleEvent[]>>;
  setLibraryLoaded: Dispatch<SetStateAction<boolean>>;
  notify: NotifyFn;
  scheduleTimer: (fn: () => void, ms: number) => ReturnType<typeof setTimeout>;
}

export async function fetchAndApplyLibrary(deps: LoadLibraryItemsDeps): Promise<MediaItem[] | null> {
  if (!deps.userId) {
    deps.setItems([]);
    deps.setSchedule([]);
    deps.setLibraryLoaded(false);
    return null;
  }
  const isCurrent = deps.libraryReqRef.current.start();
  const guard = deps.watchGuardRef.current;
  const reloadStart = guard.reloadStarted();
  let willRetry = false;
  try {
    const { items: liveItems } = await libraryApi.getLibrary();
    if (!isCurrent()) return null;
    if (deps.libraryRetryRef.current) clearTimeout(deps.libraryRetryRef.current);
    deps.libraryRetryRef.current = null;
    deps.loadedAtRef.current = Date.now();
    // Preserve lazy-hydrated episodes/cast and guarded watch state across background refreshes
    deps.setItems((prev) => {
      if (prev.length === 0) return liveItems;
      const prevById = new Map(prev.map((m) => [m.id, m]));
      return liveItems.map((fresh) => {
        const old = prevById.get(fresh.id);
        if (!old || old.libraryStatus !== fresh.libraryStatus) return fresh;
        return mergeRefreshedItem(old, fresh, guard.keepsLocal(fresh.id, reloadStart));
      });
    });
    return liveItems;
  } catch (err) {
    if (!isCurrent()) return null;
    // Says it once, then keeps trying until the server answers
    if (!deps.libraryRetryRef.current) {
      deps.notify('Could Not Load Library', err instanceof Error ? err.message : NO_ANSWER, 'warning');
    }
    willRetry = isNoAnswer(err);
    if (willRetry) {
      if (deps.libraryRetryRef.current) clearTimeout(deps.libraryRetryRef.current);
      deps.libraryRetryRef.current = deps.scheduleTimer(
        () => void deps.refreshLibraryRef.current(),
        LIBRARY_RETRY_MS
      );
    }
    return null;
  } finally {
    if (!willRetry && isCurrent()) deps.setLibraryLoaded(true);
  }
}

export async function fetchAndApplySchedule(
  userId: string | null,
  scheduleReqRef: MutableRefObject<SessionRequestTracker>,
  setSchedule: Dispatch<SetStateAction<ScheduleEvent[]>>,
  setScheduleState: Dispatch<SetStateAction<ScheduleState>>
): Promise<void> {
  if (!userId) {
    setSchedule([]);
    setScheduleState('loading');
    return;
  }
  setScheduleState((shown) => (shown === 'failed' ? 'loading' : shown));
  const isCurrent = scheduleReqRef.current.start();
  // What was there before still helps
  const fail = () => setScheduleState((shown) => (shown === 'ready' ? shown : 'failed'));
  try {
    const { events, isComplete } = await scheduleApi.getCalendar();
    if (!isCurrent()) return;
    if (isComplete) {
      setSchedule(events);
      setScheduleState('ready');
    } else {
      setSchedule((shown) => (shown.length > 0 ? shown : events));
      fail();
    }
  } catch {
    if (isCurrent()) fail();
  }
}

interface RefreshEffectsOptions {
  userId: string | null;
  items: MediaItem[];
  loadedAtRef: MutableRefObject<number>;
  refreshLibrary: () => Promise<MediaItem[] | null>;
  refreshSchedule: () => Promise<void>;
}

export function useLibraryRefreshEffects({
  userId,
  items,
  loadedAtRef,
  refreshLibrary,
  refreshSchedule,
}: RefreshEffectsOptions) {
  useEffect(() => {
    void refreshLibrary();
    void refreshSchedule();
  }, [refreshLibrary, refreshSchedule]);

  useEffect(() => {
    if (!userId) return;
    const refreshAfter = (ms: number) => {
      if (document.hidden || !loadedAtRef.current || Date.now() - loadedAtRef.current < ms) return;
      void refreshLibrary();
      void refreshSchedule();
    };
    const onVisible = () => refreshAfter(RETURN_AFTER_MS);
    const timer = setInterval(() => refreshAfter(KEEP_FRESH_MS), RETURN_AFTER_MS);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [userId, loadedAtRef, refreshLibrary, refreshSchedule]);

  // Newly imported Jellyfin titles briefly lack a poster while metadata scans finish
  const pendingPosterCount = items.filter((i) => i.libraryStatus === 'ready' && !i.poster).length;
  const pendingPosterPollsRef = useRef(0);
  useEffect(() => {
    if (pendingPosterCount === 0) {
      pendingPosterPollsRef.current = 0;
      return;
    }
    if (pendingPosterPollsRef.current >= 10) return;
    const timer = window.setTimeout(() => {
      pendingPosterPollsRef.current += 1;
      void refreshLibrary();
    }, 4000);
    return () => window.clearTimeout(timer);
  }, [pendingPosterCount, items, refreshLibrary]);
}
