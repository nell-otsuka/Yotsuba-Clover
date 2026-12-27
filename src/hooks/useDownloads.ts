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
import { isRunning, isSameTitle, nameDownload } from '../utils/downloads';
import { usePatience } from './usePatience';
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
  const joined = items.find((item) => item.joined && isSameTitle(item, download))?.joined;
  return joined ? { ...download, joined } : download;
}

export function useDownloads({ notify, canView, items, onFinished }: UseDownloadsOptions) {
  const [overview, setOverview] = useState<DownloadOverview | null>(null);
  /** Shown right away, before the server says so itself. */
  const [cancelling, setCancelling] = useState<ReadonlySet<string>>(new Set());
  const [recent, setRecent] = useState<RecentImport[]>([]);
  const [isServerAnswering, setIsServerAnswering] = useState(true);
  const isPatient = usePatience();
  const steps = useRef<Map<string, Download['step']> | null>(null);
  const suppressedGoneIdsRef = useRef<Set<string>>(new Set());
  const refreshSeqRef = useRef(0);
  const recentSeqRef = useRef(0);
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const onFinishedRef = useRef(onFinished);
  onFinishedRef.current = onFinished;

  const refreshRecent = useCallback(async () => {
    const seq = ++recentSeqRef.current;
    try {
      const next = (await downloadsApi.getRecent()).items;
      if (seq === recentSeqRef.current) setRecent(next);
    } catch {
      // The list from before stays
    }
  }, []);

  /** Tells about results of downloads that were running a moment ago. */
  const announce = useCallback(
    (downloads: Download[]) => {
      const before = steps.current;
      const nextSteps = new Map(downloads.map((d) => [d.id, d.step]));
      steps.current = nextSteps;
      if (!before) {
        for (const id of suppressedGoneIdsRef.current) {
          if (!nextSteps.has(id)) suppressedGoneIdsRef.current.delete(id);
        }
        return;
      }
      const changed = downloads.filter((d) => before.has(d.id) && before.get(d.id) !== d.step);
      for (const d of changed) {
        const name = nameDownload(withJoined(d, itemsRef.current));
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
      const isGone = hasUnannouncedGone(before, nextSteps, suppressedGoneIdsRef.current);
      if (isGone || changed.some((d) => d.step === 'ready')) {
        onFinishedRef.current();
        void refreshRecent();
      }
    },
    [notify, refreshRecent]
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

  const isBusy = overview?.downloads.some(isRunning) ?? false;
  useEffect(() => {
    if (!canView) return;
    // Asks again only after the last answer, or a slow server never gets to give one
    let timer: ReturnType<typeof setTimeout>;
    let isOver = false;
    const wait = () => {
      timer = setTimeout(
        async () => {
          if (!document.hidden) await refresh();
          if (!isOver) wait();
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

  useEffect(() => {
    if (canView) {
      void refresh();
      void refreshRecent();
      return;
    }
    refreshSeqRef.current += 1;
    recentSeqRef.current += 1;
    suppressedGoneIdsRef.current.clear();
    steps.current = null;
    setOverview(null);
    setRecent([]);
  }, [canView, refresh, refreshRecent]);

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

  /** Downloads the release picked in Pick Release. */
  const start = async (
    item: MediaItem,
    season: SeasonChoice,
    options: DownloadStart
  ): Promise<void> => {
    try {
      await downloadsApi.start(item, season, options);
      await refresh();
    } catch (err) {
      notify(
        'Could Not Start Download',
        err instanceof Error ? err.message : NO_ANSWER,
        'warning'
      );
    }
  };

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
    start,
    retry: (d: Download) => void act(() => downloadsApi.retry(d.id), 'Could Not Try Again'),
    cancel: (d: Download) => void cancel(d),
    dismiss: (d: Download) =>
      void act(() => downloadsApi.dismiss(d.id), 'Could Not Remove from List', d.id),
    searchSubtitles: (d: Download) =>
      void act(() => downloadsApi.searchSubtitles(d.id), 'Could Not Search Subtitles'),
  };
}
