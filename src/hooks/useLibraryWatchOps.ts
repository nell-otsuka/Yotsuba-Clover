import type { MutableRefObject } from 'react';
import { useCallback } from 'react';
import { NO_ANSWER } from '../api/client';
import type { MarkChoice } from '../api/libraryApi';
import { libraryApi } from '../api/libraryApi';
import type { ProgressReport } from '../api/playbackApi';
import { playbackApi } from '../api/playbackApi';
import type { MediaItem, WatchThresholds } from '../types';
import type { WatchProgressUpdate } from '../utils/watchProgress';
import {
  applyMark,
  applySavedWatchState,
  applyWatchProgress,
  pickWatchFields,
} from '../utils/watchProgress';
import type { WatchSaveGuard } from '../utils/watchSaveGuard';
import type { PerTitleSeqTracker } from './useLibraryLoader';
import type { NotifyFn } from './useToasts';

interface LibraryWatchOpsOptions {
  itemsRef: MutableRefObject<MediaItem[]>;
  watchGuardRef: MutableRefObject<WatchSaveGuard>;
  sessionSeqRef: MutableRefObject<number>;
  saveProgressSeqRef: MutableRefObject<PerTitleSeqTracker>;
  watchThresholds: WatchThresholds;
  patchItem: (item: MediaItem, patch: Partial<MediaItem>) => void;
  notify: NotifyFn;
}

async function performSaveWatchProgress(
  item: MediaItem,
  report: ProgressReport,
  opts: LibraryWatchOpsOptions
) {
  if (!report.stopped) {
    await playbackApi.reportProgress(report);
    return;
  }
  const sessionSeq = opts.sessionSeqRef.current;
  const isLatestSave = opts.saveProgressSeqRef.current.start(item.id);
  const guard = opts.watchGuardRef.current;
  guard.saveStarted(item.id);
  try {
    const { saved } = await playbackApi.reportProgress(report);
    if (saved && opts.sessionSeqRef.current === sessionSeq && isLatestSave()) {
      const current = opts.itemsRef.current.find((m) => m.id === saved.id) || item;
      opts.patchItem(current, applySavedWatchState(current, saved));
    }
  } finally {
    guard.saveEnded(item.id);
  }
}

async function performMarkWatched(
  item: MediaItem,
  choice: MarkChoice,
  opts: LibraryWatchOpsOptions
): Promise<void> {
  const sessionSeq = opts.sessionSeqRef.current;
  const isLatestSave = opts.saveProgressSeqRef.current.start(item.id);
  const guard = opts.watchGuardRef.current;
  const before = opts.itemsRef.current.find((m) => m.id === item.id) ?? item;
  guard.changed(item.id);
  guard.saveStarted(item.id);
  opts.patchItem(before, applyMark(before, choice));
  try {
    const { saved, aniList } = await libraryApi.setWatched(item.jellyfinId!, choice);
    if (opts.sessionSeqRef.current !== sessionSeq) return;
    if (isLatestSave()) {
      const current = opts.itemsRef.current.find((m) => m.id === saved.id) || item;
      opts.patchItem(current, {
        ...applySavedWatchState(current, saved),
        ...(choice.watched ? { shelved: undefined } : {}),
      });
    }
    if (aniList === 'failed') {
      opts.notify('Could Not Update AniList', 'It is marked as watched here', 'warning');
    } else if (aniList === 'kept') {
      opts.notify('AniList Does Not Answer', 'It is marked as watched here and sent later', 'neutral');
    }
  } catch (err) {
    if (opts.sessionSeqRef.current !== sessionSeq) return;
    if (isLatestSave()) {
      opts.patchItem(before, { ...pickWatchFields(before), episodes: before.episodes });
    }
    opts.notify(
      choice.watched ? 'Could Not Mark as Watched' : 'Could Not Mark as Not Watched',
      err instanceof Error ? err.message : NO_ANSWER,
      'warning'
    );
  } finally {
    guard.saveEnded(item.id);
  }
}

async function performChangeRewatch(
  item: MediaItem,
  seasons: number[] | null,
  opts: LibraryWatchOpsOptions
): Promise<MediaItem | null> {
  const sessionSeq = opts.sessionSeqRef.current;
  const guard = opts.watchGuardRef.current;
  guard.saveStarted(item.id);
  try {
    const { saved } = await (seasons
      ? libraryApi.startRewatch(item.jellyfinId!, seasons)
      : libraryApi.stopRewatch(item.jellyfinId!));
    if (opts.sessionSeqRef.current !== sessionSeq) return null;
    const current = opts.itemsRef.current.find((m) => m.id === saved.id) || item;
    const patch = { ...applySavedWatchState(current, saved), shelved: undefined };
    opts.patchItem(current, patch);
    return { ...current, ...patch };
  } catch (err) {
    if (opts.sessionSeqRef.current !== sessionSeq) return null;
    opts.notify(
      seasons ? 'Could Not Start Rewatch' : 'Could Not Stop Rewatch',
      err instanceof Error ? err.message : NO_ANSWER,
      'warning'
    );
    return null;
  } finally {
    guard.saveEnded(item.id);
  }
}

export function useLibraryWatchOps(opts: LibraryWatchOpsOptions) {
  const { itemsRef, watchGuardRef, sessionSeqRef, saveProgressSeqRef, watchThresholds, patchItem, notify } = opts;
  const recordWatchProgress = useCallback(
    (item: MediaItem, update: WatchProgressUpdate) => {
      watchGuardRef.current.changed(item.id);
      patchItem(item, { ...applyWatchProgress(item, update, watchThresholds), shelved: undefined });
    },
    [watchGuardRef, patchItem, watchThresholds]
  );

  const saveWatchProgress = useCallback(
    (item: MediaItem, report: ProgressReport) =>
      performSaveWatchProgress(item, report, { itemsRef, watchGuardRef, sessionSeqRef, saveProgressSeqRef, watchThresholds, patchItem, notify }),
    [itemsRef, watchGuardRef, sessionSeqRef, saveProgressSeqRef, watchThresholds, patchItem, notify]
  );

  const markWatched = useCallback(
    (item: MediaItem, choice: MarkChoice) =>
      performMarkWatched(item, choice, { itemsRef, watchGuardRef, sessionSeqRef, saveProgressSeqRef, watchThresholds, patchItem, notify }),
    [itemsRef, watchGuardRef, sessionSeqRef, saveProgressSeqRef, watchThresholds, patchItem, notify]
  );

  const leaveContinueWatching = useCallback(
    async (item: MediaItem): Promise<void> => {
      const sessionSeq = sessionSeqRef.current;
      patchItem(item, { shelved: true });
      try {
        await libraryApi.leaveContinueWatching(item.jellyfinId!);
      } catch (err) {
        if (sessionSeqRef.current !== sessionSeq) return;
        patchItem(item, { shelved: undefined });
        notify('Could Not Remove from Continue Watching', err instanceof Error ? err.message : NO_ANSWER, 'warning');
      }
    },
    [sessionSeqRef, patchItem, notify]
  );

  const changeRewatch = useCallback(
    (item: MediaItem, seasons: number[] | null) =>
      performChangeRewatch(item, seasons, { itemsRef, watchGuardRef, sessionSeqRef, saveProgressSeqRef, watchThresholds, patchItem, notify }),
    [itemsRef, watchGuardRef, sessionSeqRef, saveProgressSeqRef, watchThresholds, patchItem, notify]
  );

  return { recordWatchProgress, saveWatchProgress, markWatched, leaveContinueWatching, changeRewatch };
}
