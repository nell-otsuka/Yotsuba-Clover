import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError } from '../api/client';
import { downloadsApi } from '../api/downloadsApi';
import { Download, DownloadOverview, MediaItem, RecentImport, UserAccount } from '../types';
import { describeStep, isRunning } from '../utils/downloads';
import { canViewAdminPages } from '../utils/roles';
import { NotifyFn } from './useToasts';

const BUSY_POLL_MS = 2000;
const IDLE_POLL_MS = 8000;

const NOTHING: DownloadOverview = { downloads: [], speedMBs: null, freeGB: null, unreachable: [] };

interface UseDownloadsOptions {
  notify: NotifyFn;
  currentUser: UserAccount | null;
  onFinished: () => void;
  /** Called when a season or movie is downloading already. */
  onAlreadyRunning: (replace: () => void) => void;
}

const nameOf = ({ title, season }: Pick<Download, 'title' | 'season'>) =>
  season === null ? title : `${title} · Season ${season}`;

export function useDownloads({
  notify,
  currentUser,
  onFinished,
  onAlreadyRunning,
}: UseDownloadsOptions) {
  const canView = canViewAdminPages(currentUser?.role);
  const [overview, setOverview] = useState<DownloadOverview | null>(null);
  const [recent, setRecent] = useState<RecentImport[]>([]);
  const [isServerAnswering, setIsServerAnswering] = useState(true);
  const steps = useRef<Map<string, Download['step']> | null>(null);
  const onFinishedRef = useRef(onFinished);
  onFinishedRef.current = onFinished;

  const refreshRecent = useCallback(async () => {
    try {
      setRecent((await downloadsApi.getRecent()).items);
    } catch {
      // The list from before stays
    }
  }, []);

  /** Tells about results of downloads that were running a moment ago. */
  const announce = useCallback(
    (downloads: Download[]) => {
      const before = steps.current;
      steps.current = new Map(downloads.map((d) => [d.id, d.step]));
      if (!before) return;
      const changed = downloads.filter((d) => before.has(d.id) && before.get(d.id) !== d.step);
      for (const d of changed) {
        if (d.step === 'ready') notify('Ready to Watch', nameOf(d), 'success');
        if (d.step === 'nothing' || d.step === 'failed') {
          notify(describeStep(d), [nameOf(d), d.reason].filter(Boolean).join(': '), 'warning');
        }
      }
      const isGone = [...before.keys()].some((id) => !steps.current!.has(id));
      if (isGone || changed.some((d) => d.step === 'ready')) {
        onFinishedRef.current();
        void refreshRecent();
      }
    },
    [notify, refreshRecent]
  );

  const refresh = useCallback(async () => {
    try {
      const next = await downloadsApi.getOverview();
      announce(next.downloads);
      setOverview(next);
      setIsServerAnswering(true);
    } catch {
      setIsServerAnswering(false);
    }
  }, [announce]);

  const isBusy = overview?.downloads.some(isRunning) ?? false;
  useEffect(() => {
    if (!canView) return;
    const timer = setInterval(() => void refresh(), isBusy ? BUSY_POLL_MS : IDLE_POLL_MS);
    return () => clearInterval(timer);
  }, [canView, isBusy, refresh]);

  useEffect(() => {
    if (canView) {
      void refresh();
      void refreshRecent();
      return;
    }
    steps.current = null;
    setOverview(null);
    setRecent([]);
  }, [canView, refresh, refreshRecent]);

  const act = async (work: () => Promise<unknown>, failedTitle: string): Promise<boolean> => {
    try {
      await work();
      await refresh();
      return true;
    } catch (err) {
      notify(failedTitle, err instanceof Error ? err.message : 'Server error', 'warning');
      return false;
    }
  };

  /** Without a release, the best one is chosen automatically. */
  const start = async (
    item: MediaItem,
    season: number | null,
    options: { releaseId?: string; replace?: boolean } = {}
  ): Promise<void> => {
    try {
      await downloadsApi.start(item, season, options);
      await refresh();
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        onAlreadyRunning(() => void start(item, season, { ...options, replace: true }));
        return;
      }
      notify('Could Not Start Download', err instanceof Error ? err.message : 'Server error', 'warning');
    }
  };

  return {
    ...(overview ?? NOTHING),
    recent,
    isLoaded: overview !== null,
    isServerAnswering,
    start,
    retry: (d: Download) => void act(() => downloadsApi.retry(d.id), 'Could Not Try Again'),
    tryAnotherRelease: (d: Download) =>
      void act(() => downloadsApi.tryAnotherRelease(d.id), 'Could Not Replace It'),
    cancel: (d: Download) => void act(() => downloadsApi.cancel(d.id), 'Could Not Cancel'),
    dismiss: (d: Download) => void act(() => downloadsApi.dismiss(d.id), 'Could Not Remove It'),
    searchSubtitles: (d: Download) =>
      void act(() => downloadsApi.searchSubtitles(d.id), 'Could Not Search Subtitles'),
  };
}
