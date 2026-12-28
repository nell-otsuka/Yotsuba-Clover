import type { MutableRefObject } from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { PlaybackInfo, ProgressReport } from '../api/playbackApi';
import type { EpisodeItem, MediaItem, WatchThresholds } from '../types';
import { computeWatchedPct } from '../utils/playbackHelpers';
import type { WatchProgressUpdate } from '../utils/watchProgress';

interface LatestProgressSnapshot {
  item: MediaItem;
  positionSec: number;
  durationSec: number;
  seasonNumber?: number;
  episodeNumber?: number;
}

interface UseWatchProgressSyncOptions {
  item: MediaItem;
  currentEpisode: EpisodeItem | undefined;
  playingSeason: number;
  chosenInfo: PlaybackInfo | null;
  durationSec: number;
  currentTime: number;
  watchThresholds: WatchThresholds;
  onWatchProgress: (item: MediaItem, update: WatchProgressUpdate) => void;
  onSaveProgress: (item: MediaItem, report: ProgressReport) => Promise<void>;
}

function useProgressFlushCallbacks(
  options: UseWatchProgressSyncOptions,
  progressDirtyRef: MutableRefObject<boolean>,
  latestProgressRef: MutableRefObject<LatestProgressSnapshot>,
  finishedRef: MutableRefObject<{ id: string; durationSec: number } | null>
) {
  const { item, currentEpisode, playingSeason, durationSec, onWatchProgress, onSaveProgress } = options;
  const onWatchProgressRef = useRef(onWatchProgress);
  onWatchProgressRef.current = onWatchProgress;

  // Flush the latest watch position into the library state whenever the player closes
  useEffect(() => {
    return () => {
      if (!progressDirtyRef.current) return;
      const snap = latestProgressRef.current;
      onWatchProgressRef.current(snap.item, {
        positionSec: snap.positionSec,
        durationSec: snap.durationSec,
        seasonNumber: snap.seasonNumber,
        episodeNumber: snap.episodeNumber,
      });
    };
  }, [progressDirtyRef, latestProgressRef]);

  const flushDirtyProgress = useCallback(() => {
    if (!progressDirtyRef.current) return;
    const snap = latestProgressRef.current;
    onWatchProgressRef.current(snap.item, {
      positionSec: snap.positionSec,
      durationSec: snap.durationSec,
      seasonNumber: snap.seasonNumber,
      episodeNumber: snap.episodeNumber,
    });
    progressDirtyRef.current = false;
  }, [progressDirtyRef, latestProgressRef]);

  const reportEndedProgress = useCallback(() => {
    progressDirtyRef.current = false;
    onWatchProgressRef.current(item, {
      positionSec: durationSec,
      durationSec,
      seasonNumber: currentEpisode ? playingSeason : undefined,
      episodeNumber: currentEpisode?.number,
    });
  }, [progressDirtyRef, item, durationSec, currentEpisode, playingSeason]);

  const saveProgress = (report: ProgressReport) => {
    const finished = finishedRef.current;
    if (!report.stopped || report.itemId !== finished?.id) return onSaveProgress(item, report);
    finishedRef.current = null;
    return onSaveProgress(item, { ...report, positionSec: finished.durationSec });
  };

  return { onWatchProgressRef, flushDirtyProgress, reportEndedProgress, saveProgress };
}

export function useWatchProgressSync(options: UseWatchProgressSyncOptions) {
  const { item, currentEpisode, playingSeason, chosenInfo, durationSec, currentTime, watchThresholds } = options;
  const [seekRequest, setSeekRequest] = useState<{ sec: number; nonce: number; save?: boolean } | null>(null);
  const seekNonceRef = useRef(0);
  const finishedRef = useRef<{ id: string; durationSec: number } | null>(null);
  const progressDirtyRef = useRef(false);
  const latestProgressRef = useRef<LatestProgressSnapshot>({ item, positionSec: 0, durationSec: 0 });
  latestProgressRef.current = {
    item, positionSec: currentTime, durationSec,
    seasonNumber: currentEpisode ? playingSeason : undefined,
    episodeNumber: currentEpisode?.number,
  };

  const flush = useProgressFlushCallbacks(options, progressDirtyRef, latestProgressRef, finishedRef);
  const triggerSeek = useCallback((sec: number, save = true) => {
    progressDirtyRef.current = true;
    seekNonceRef.current += 1;
    setSeekRequest({ sec, nonce: seekNonceRef.current, save });
  }, []);

  const watchedPct = computeWatchedPct({
    hasChosenInfo: chosenInfo !== null,
    progressDirty: progressDirtyRef.current,
    currentTime,
    durationSec,
  });
  // The watched mark appears the moment the episode counts as finished
  const countsAsFinished = watchedPct >= watchThresholds.maxResumePct;
  const { onWatchProgressRef } = flush;
  useEffect(() => {
    if (!countsAsFinished) return;
    const { item: finishedItem, ...progress } = latestProgressRef.current;
    onWatchProgressRef.current(finishedItem, progress);
  }, [countsAsFinished, onWatchProgressRef]);

  return {
    seekRequest,
    setSeekRequest,
    finishedRef,
    progressDirtyRef,
    watchedPct,
    triggerSeek,
    flushDirtyProgress: flush.flushDirtyProgress,
    saveProgress: flush.saveProgress,
    reportEndedProgress: flush.reportEndedProgress,
  };
}
