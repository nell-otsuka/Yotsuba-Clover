import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  CategoryTab,
  MediaItem,
  ScheduleEvent,
  ScheduleState,
  UserAccount,
  WatchThresholds,
} from '../types';
import { DEFAULT_WATCH_THRESHOLDS } from '../types';
import { fitEvents, fitItems } from '../utils/categories';
import { mediaTypeOf } from '../utils/format';
import { mergeSchedule } from '../utils/schedule';
import { WatchSaveGuard } from '../utils/watchSaveGuard';
import {
  buildDeletedTitlePatch,
  buildRemovedCatalogPatch,
  buildLibraryActions,
} from './libraryActions';
import { useLibraryItemDetail } from './useLibraryDetail';
import {
  createPerTitleSeqTracker,
  createSessionRequestTracker,
  fetchAndApplyLibrary,
  fetchAndApplySchedule,
  isNoAnswer,
  mergeRefreshedItem,
  useLibraryRefreshEffects,
} from './useLibraryLoader';
import { useLibraryWatchOps } from './useLibraryWatchOps';
import type { NotifyFn } from './useToasts';

export {
  buildDeletedTitlePatch,
  buildRemovedCatalogPatch,
  createPerTitleSeqTracker,
  createSessionRequestTracker,
  isNoAnswer,
  mergeRefreshedItem,
};

interface UseLibraryOptions {
  notify: NotifyFn;
  onRefreshSystem?: () => void;
  currentUser: UserAccount | null;
  watchThresholds?: WatchThresholds;
  /** Categories that have a library. */
  categories: CategoryTab[];
  onItemMutated?: (
    target: { id: string; tmdbId: number; mediaType: 'movie' | 'tv' },
    patch: Partial<MediaItem>
  ) => void;
}

function useLibraryRefsAndTimers(
  userId: string | null,
  onItemMutated?: UseLibraryOptions['onItemMutated'],
  onRefreshSystem?: () => void
) {
  const inFlightCatalogRef = useRef<Set<string>>(new Set());
  const onItemMutatedRef = useRef(onItemMutated);
  onItemMutatedRef.current = onItemMutated;
  const onRefreshSystemRef = useRef(onRefreshSystem);
  onRefreshSystemRef.current = onRefreshSystem;
  const watchGuardRef = useRef(new WatchSaveGuard());
  const detailSeqRef = useRef<Map<string, number>>(new Map());
  const saveProgressSeqRef = useRef(createPerTitleSeqTracker());
  const libraryReqRef = useRef(createSessionRequestTracker());
  const scheduleReqRef = useRef(createSessionRequestTracker());
  const sessionSeqRef = useRef(0);
  const libraryRetryRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const loadedAtRef = useRef(0);
  const pendingTimersRef = useRef<Set<ReturnType<typeof setTimeout>>>(new Set());

  const clearPendingTimers = useCallback(() => {
    for (const timer of pendingTimersRef.current) clearTimeout(timer);
    pendingTimersRef.current.clear();
  }, []);

  const scheduleTimer = useCallback((fn: () => void, ms: number) => {
    const timer = setTimeout(() => {
      pendingTimersRef.current.delete(timer);
      fn();
    }, ms);
    pendingTimersRef.current.add(timer);
    return timer;
  }, []);

  useEffect(() => clearPendingTimers, [clearPendingTimers]);

  useEffect(() => {
    sessionSeqRef.current += 1;
    libraryReqRef.current.bumpSession();
    scheduleReqRef.current.bumpSession();
    detailSeqRef.current.clear();
    inFlightCatalogRef.current.clear();
    saveProgressSeqRef.current.clear();
    clearPendingTimers();
    libraryRetryRef.current = null;
  }, [userId, clearPendingTimers]);

  return {
    inFlightCatalogRef, onItemMutatedRef, onRefreshSystemRef, watchGuardRef,
    detailSeqRef, saveProgressSeqRef, libraryReqRef, scheduleReqRef,
    sessionSeqRef, libraryRetryRef, loadedAtRef, scheduleTimer,
  };
}

export function useLibrary({
  notify,
  onRefreshSystem,
  currentUser,
  watchThresholds = DEFAULT_WATCH_THRESHOLDS,
  categories,
  onItemMutated,
}: UseLibraryOptions) {
  const userId = currentUser?.id ?? null;
  const isAdmin = currentUser?.role === 'admin';
  const [items, setItems] = useState<MediaItem[]>([]);
  const [schedule, setSchedule] = useState<ScheduleEvent[]>([]);
  const [scheduleState, setScheduleState] = useState<ScheduleState>('loading');
  const [libraryLoaded, setLibraryLoaded] = useState(false);
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const refs = useLibraryRefsAndTimers(userId, onItemMutated, onRefreshSystem);
  const { scheduleTimer, libraryReqRef, scheduleReqRef, watchGuardRef, libraryRetryRef, loadedAtRef, onItemMutatedRef } = refs;

  const patchItem = useCallback((item: MediaItem, patch: Partial<MediaItem>) => {
    const mediaType = mediaTypeOf(item.format);
    setItems((prev) =>
      prev.map((m) =>
        m.id === item.id ||
        (item.tmdbId > 0 && m.tmdbId === item.tmdbId && mediaTypeOf(m.format) === mediaType)
          ? { ...m, ...patch }
          : m
      )
    );
    onItemMutatedRef.current?.({ id: item.id, tmdbId: item.tmdbId, mediaType }, patch);
  }, [onItemMutatedRef]);

  const refreshLibraryRef = useRef<() => Promise<unknown>>(async () => null);
  const refreshLibrary = useCallback(async (): Promise<MediaItem[] | null> => {
    return fetchAndApplyLibrary({
      userId, libraryReqRef, watchGuardRef, libraryRetryRef, loadedAtRef,
      refreshLibraryRef, setItems, setSchedule, setLibraryLoaded, notify, scheduleTimer,
    });
  }, [userId, notify, scheduleTimer, libraryReqRef, watchGuardRef, libraryRetryRef, loadedAtRef]);
  refreshLibraryRef.current = refreshLibrary;

  const refreshSchedule = useCallback(async () => {
    return fetchAndApplySchedule(userId, scheduleReqRef, setSchedule, setScheduleState);
  }, [userId, scheduleReqRef]);

  useLibraryRefreshEffects({ userId, items, loadedAtRef, refreshLibrary, refreshSchedule });
  const loadItemDetail = useLibraryItemDetail({
    itemsRef, watchGuardRef, sessionSeqRef: refs.sessionSeqRef,
    detailSeqRef: refs.detailSeqRef, patchItem, scheduleTimer,
  });
  const watchOps = useLibraryWatchOps({
    itemsRef, watchGuardRef, sessionSeqRef: refs.sessionSeqRef,
    saveProgressSeqRef: refs.saveProgressSeqRef, watchThresholds, patchItem, notify,
  });
  const actions = buildLibraryActions({
    isAdmin, sessionSeqRef: refs.sessionSeqRef, inFlightCatalogRef: refs.inFlightCatalogRef, onItemMutatedRef: refs.onItemMutatedRef,
    onRefreshSystemRef: refs.onRefreshSystemRef, setItems, patchItem,
    refreshLibrary, loadItemDetail, scheduleTimer, notify,
  });

  const shownItems = useMemo(() => fitItems(items, categories), [items, categories]);
  const librarySchedule = useMemo(
    () => mergeSchedule(fitEvents(schedule, categories), shownItems),
    [schedule, shownItems, categories]
  );

  return {
    items: shownItems, libraryLoaded, schedule: librarySchedule, scheduleState,
    refreshLibrary, refreshSchedule, patchItem, loadItemDetail, ...watchOps, ...actions,
  };
}
