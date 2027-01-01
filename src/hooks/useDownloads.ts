import type { MutableRefObject } from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { NO_ANSWER } from '../api/client';
import { downloadsApi } from '../api/downloadsApi';
import type {
  Download,
  DownloadOverview,
  MediaItem,
  RecentImport,
  SeasonChoice,
  DownloadStart,
} from '../types';
import { isRunning, nameDownload } from '../utils/downloads';
import { usePatience } from './usePatience';
import { findOwner } from '../utils/cards';
import type { NotifyFn } from './useToasts';

const BUSY_POLL_MS = 2000;
const IDLE_POLL_MS = 8000;

const NOTHING: DownloadOverview = { downloads: [], speedMBs: null, freeGB: null, unreachable: [] };

interface UseDownloadsOptions {
  notify: NotifyFn;
  canView: boolean;
  /** The library, which knows how the seasons of a title are shown. */
  items: MediaItem[];
  onFinished: () => void;
}

/** Detects unexpected disappeared downloads before clearing suppressed IDs. */
export function hasUnannouncedGone(
  before: Map<string, Download['step']>,
  nextSteps: Map<string, Download['step']>,
  suppressed: Set<string>
): boolean {
  const isGone = [...before.entries()].some(([id, prevStep]) => {
    if (nextSteps.has(id)) return false;
    if (suppressed.has(id)) return false;
    return prevStep !== 'failed' && prevStep !== 'ready';
  });
  for (const id of suppressed) {
    if (!nextSteps.has(id)) suppressed.delete(id);
  }
  return isGone;
}

/** With the running numbers of its title, when that has no seasons of its own. */
function withJoined(download: Download, items: MediaItem[]): Download {
  const joined = findOwner(items, download)?.joined ?? download.joined;
  return joined ? { ...download, joined } : download;
}

function pruneSuppressed(suppressed: Set<string>, nextSteps: Map<string, Download['step']>): void {
  for (const id of suppressed) {
    if (!nextSteps.has(id)) suppressed.delete(id);
  }
}

function notifyStepChanges(
  changed: Download[],
  items: MediaItem[],
  notify: NotifyFn
): void {
  for (const d of changed) {
    const name = nameDownload(withJoined(d, items));
    if (d.step === 'ready') {
      notify(d.replacing ? 'Release Replaced' : 'Ready to Watch', name, 'success');
    }
    if (d.step === 'failed') {
      notify(
        d.replacing ? 'Replacement Failed' : 'Download Failed',
        [name, d.reason].filter(Boolean).join(': '),
        'warning'
      );
    }
  }
}

function useDownloadsPolling(canView: boolean, isBusy: boolean, refresh: () => Promise<void>) {
  useEffect(() => {
    if (!canView) return;
    // Asks again only after the last answer, or a slow server never gets to give one
    let timer: ReturnType<typeof setTimeout>;
    let isOver = false;
    const tick = async () => {
      if (!document.hidden) await refresh();
      if (!isOver) wait();
    };
    const wait = () => {
      timer = setTimeout(
        () => {
          void tick();
        },
        isBusy ? BUSY_POLL_MS : IDLE_POLL_MS
      );
    };
    const onVisible = () => {
      if (!document.hidden) void refresh();
    };
    wait();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      isOver = true;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [canView, isBusy, refresh]);
}

function useDownloadsAnnouncer(
  itemsRef: MutableRefObject<MediaItem[]>,
  notify: NotifyFn,
  onFinishedRef: MutableRefObject<() => void>,
  refreshRecent: () => Promise<void>
) {
  const stepsRef = useRef<Map<string, Download['step']> | null>(null);
  const suppressedGoneIdsRef = useRef<Set<string>>(new Set());

  const announce = useCallback(
    (downloads: Download[]) => {
      const before = stepsRef.current;
      const nextSteps = new Map(downloads.map((d) => [d.id, d.step]));
      stepsRef.current = nextSteps;
      if (!before) {
        pruneSuppressed(suppressedGoneIdsRef.current, nextSteps);
        return;
      }
      const changed = downloads.filter((d) => before.has(d.id) && before.get(d.id) !== d.step);
      notifyStepChanges(changed, itemsRef.current, notify);
      const isGone = hasUnannouncedGone(before, nextSteps, suppressedGoneIdsRef.current);
      if (isGone || changed.some((d) => d.step === 'ready')) {
        onFinishedRef.current();
        void refreshRecent();
      }
    },
    [itemsRef, notify, onFinishedRef, refreshRecent]
  );

  return { stepsRef, suppressedGoneIdsRef, announce };
}

function useDownloadsActions(
  suppressedGoneIdsRef: MutableRefObject<Set<string>>,
  onFinishedRef: MutableRefObject<() => void>,
  refresh: () => Promise<void>,
  notify: NotifyFn
) {
  /** Shown right away, before the server says so itself. */
  const [cancelling, setCancelling] = useState<ReadonlySet<string>>(new Set());

  const act = async (
    work: () => Promise<unknown>,
    failedTitle: string,
    suppressGoneId?: string
  ): Promise<boolean> => {
    if (suppressGoneId) suppressedGoneIdsRef.current.add(suppressGoneId);
    try {
      await work();
      await refresh();
      return true;
    } catch (err) {
      if (suppressGoneId) suppressedGoneIdsRef.current.delete(suppressGoneId);
      notify(failedTitle, err instanceof Error ? err.message : NO_ANSWER, 'warning');
      return false;
    }
  };

  const cancel = async (d: Download): Promise<void> => {
    const mark = (isOn: boolean) =>
      setCancelling((ids) => new Set(isOn ? [...ids, d.id] : [...ids].filter((id) => id !== d.id)));
    mark(true);
    const failedTitle = d.step === 'failed' ? 'Could Not Remove Download' : 'Could Not Cancel';
    await act(() => downloadsApi.cancel(d.id), failedTitle, d.id);
    mark(false);
    // Episodes that were installed are gone
    onFinishedRef.current();
  };

  return {
    cancelling,
    start: async (item: MediaItem, season: SeasonChoice, options: DownloadStart): Promise<void> => {
      await act(() => downloadsApi.start(item, season, options), 'Could Not Start Download');
    },
    retry: (d: Download) => void act(() => downloadsApi.retry(d.id), 'Could Not Try Again'),
    cancel: (d: Download) => void cancel(d),
    dismiss: (d: Download) =>
      void act(() => downloadsApi.dismiss(d.id), 'Could Not Remove from List', d.id),
    searchSubtitles: (d: Download) =>
      void act(() => downloadsApi.searchSubtitles(d.id), 'Could Not Search Subtitles'),
  };
}

function useDownloadsFeed(
  canView: boolean,
  itemsRef: MutableRefObject<MediaItem[]>,
  notify: NotifyFn,
  onFinishedRef: MutableRefObject<() => void>
) {
  const [overview, setOverview] = useState<DownloadOverview | null>(null);
  const [recent, setRecent] = useState<RecentImport[]>([]);
  const [isServerAnswering, setIsServerAnswering] = useState(true);
  const refreshSeqRef = useRef(0);
  const recentSeqRef = useRef(0);

  const refreshRecent = useCallback(async () => {
    const seq = ++recentSeqRef.current;
    try {
      const next = (await downloadsApi.getRecent()).items;
      if (seq === recentSeqRef.current) setRecent(next);
    } catch {
      // The list from before stays
    }
  }, []);

  const { stepsRef, suppressedGoneIdsRef, announce } = useDownloadsAnnouncer(
    itemsRef,
    notify,
    onFinishedRef,
    refreshRecent
  );

  const refresh = useCallback(async () => {
    const seq = ++refreshSeqRef.current;
    try {
      const next = await downloadsApi.getOverview();
      if (seq !== refreshSeqRef.current) return;
      announce(next.downloads);
      setOverview(next);
      setIsServerAnswering(true);
    } catch {
      if (seq === refreshSeqRef.current) setIsServerAnswering(false);
    }
  }, [announce]);

  useDownloadsPolling(canView, overview?.downloads.some(isRunning) ?? false, refresh);

  useEffect(() => {
    if (canView) {
      void refresh();
      void refreshRecent();
      return;
    }
    refreshSeqRef.current += 1;
    recentSeqRef.current += 1;
    suppressedGoneIdsRef.current.clear();
    stepsRef.current = null;
    setOverview(null);
    setRecent([]);
  }, [canView, refresh, refreshRecent, stepsRef, suppressedGoneIdsRef]);

  return { overview, recent, isServerAnswering, suppressedGoneIdsRef, refresh };
}

export function useDownloads({ notify, canView, items, onFinished }: UseDownloadsOptions) {
  const isPatient = usePatience(canView ? 'active' : 'off');
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const onFinishedRef = useRef(onFinished);
  onFinishedRef.current = onFinished;

  const { overview, recent, isServerAnswering, suppressedGoneIdsRef, refresh } = useDownloadsFeed(
    canView,
    itemsRef,
    notify,
    onFinishedRef
  );

  const { cancelling, ...actions } = useDownloadsActions(
    suppressedGoneIdsRef,
    onFinishedRef,
    refresh,
    notify
  );

  const known = overview ?? NOTHING;
  const shown = useMemo(
    () => known.downloads.map((d) => withJoined(d, items)),
    [known.downloads, items]
  );

  return {
    ...known,
    downloads:
      cancelling.size === 0
        ? shown
        : shown.map((d) => (cancelling.has(d.id) ? { ...d, isCancelling: true } : d)),
    recent,
    isLoaded: overview !== null,
    /** Nothing has to wait for the first answer any longer. */
    isSettled: overview !== null || !isServerAnswering || !isPatient,
    isServerAnswering,
    ...actions,
  };
}
