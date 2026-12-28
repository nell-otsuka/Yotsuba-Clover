import { useCallback, useEffect } from 'react';
import type { PlaybackInfo, ProgressReport } from '../api/playbackApi';
import { playbackApi } from '../api/playbackApi';
import type { EpisodeItem, MediaItem, WatchThresholds } from '../types';
import { computeWatchedPct } from '../utils/playbackHelpers';
import type { WatchProgressUpdate } from '../utils/watchProgress';
import type { WatchSession } from './useWatchSession';

/** While the page closes, only a request that outlives it arrives. */
export type SaveProgress = (report: ProgressReport, leavingPage?: boolean) => Promise<void>;

interface UseWatchProgressSyncOptions {
  item: MediaItem;
  session: WatchSession;
  currentEpisode: EpisodeItem | undefined;
  playingSeason: number;
  chosenInfo: PlaybackInfo | null;
  durationSec: number;
  currentTime: number;
  watchThresholds: WatchThresholds;
  onWatchProgress: (item: MediaItem, update: WatchProgressUpdate) => void;
  onSaveProgress: (item: MediaItem, report: ProgressReport) => Promise<void>;
}

export function useWatchProgressSync(options: UseWatchProgressSyncOptions) {
  const {
    item, session, currentEpisode, playingSeason, chosenInfo, durationSec, currentTime,
    watchThresholds, onWatchProgress, onSaveProgress,
  } = options;
  const { progressDirtyRef, latestProgressRef, savedFinishedIdRef, reportProgress } = session;
  const seasonNumber = currentEpisode ? playingSeason : undefined;
  const episodeNumber = currentEpisode?.number;
  latestProgressRef.current = {
    item,
    update: { positionSec: currentTime, durationSec, seasonNumber, episodeNumber },
  };

  const reportEndedProgress = useCallback(() => {
    progressDirtyRef.current = false;
    onWatchProgress(item, { positionSec: durationSec, durationSec, seasonNumber, episodeNumber });
  }, [progressDirtyRef, onWatchProgress, item, durationSec, seasonNumber, episodeNumber]);

  const saveProgress: SaveProgress = useCallback(async (report, leavingPage = false) => {
    // Its player still says where it was when the outro was skipped
    if (report.itemId === savedFinishedIdRef.current) return;
    if (leavingPage) await playbackApi.reportProgress(report, { keepalive: true });
    else await onSaveProgress(item, report);
  }, [savedFinishedIdRef, onSaveProgress, item]);

  const mediaSourceId = chosenInfo?.mediaSourceId;
  const saveFinished = useCallback((itemId: string) => {
    if (savedFinishedIdRef.current === itemId) return;
    savedFinishedIdRef.current = itemId;
    void onSaveProgress(item, {
      itemId, mediaSourceId: mediaSourceId ?? itemId, positionSec: durationSec, isPaused: true, stopped: true,
    }).catch(() => {});
  }, [savedFinishedIdRef, item, mediaSourceId, durationSec, onSaveProgress]);

  const watchedPct = computeWatchedPct({
    hasChosenInfo: chosenInfo !== null,
    progressDirty: progressDirtyRef.current,
    currentTime,
    durationSec,
  });
  // The watched mark appears the moment the episode counts as finished
  const countsAsFinished = watchedPct >= watchThresholds.maxResumePct;
  useEffect(() => {
    if (countsAsFinished) reportProgress();
  }, [countsAsFinished, reportProgress]);

  return { watchedPct, saveProgress, saveFinished, reportEndedProgress };
}
