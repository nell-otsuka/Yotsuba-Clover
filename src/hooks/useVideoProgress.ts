import type { MutableRefObject, RefObject, SyntheticEvent } from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { PlaybackInfo } from '../api/playbackApi';
import { shouldFlushProgress } from '../utils/playbackHelpers';
import { startPlaying } from './useVideoElementSync';
import type { SaveProgress } from './useWatchProgressSync';

interface ProgressRefs {
  saveProgressRef: MutableRefObject<SaveProgress>;
  isPlayingRef: MutableRefObject<boolean>;
  lastTimeRef: MutableRefObject<number>;
  playbackStartedRef: MutableRefObject<boolean>;
  explicitSeekRef: MutableRefObject<boolean>;
  stoppedReportedRef: MutableRefObject<boolean>;
  reportedRef: MutableRefObject<{ sec: number; at: number } | null>;
  resumeAppliedRef: MutableRefObject<boolean>;
  appliedSeekNonceRef: MutableRefObject<number | null>;
  pendingSeekRef: MutableRefObject<number | null>;
  initialSeekSecRef: MutableRefObject<number | null>;
  failuresRef: MutableRefObject<number>;
}

function canFlushNow(refs: ProgressRefs, positionSec = refs.lastTimeRef.current): boolean {
  return shouldFlushProgress({
    positionSec,
    playbackStarted: refs.playbackStartedRef.current,
    explicitSeek: refs.explicitSeekRef.current,
    stoppedReported: refs.stoppedReportedRef.current,
    reported: refs.reportedRef.current,
  });
}

function useProgressRefs(
  saveProgress: SaveProgress,
  isPlaying: boolean,
  seekRequest: { sec: number; nonce: number; save?: boolean } | null
): ProgressRefs {
  const saveProgressRef = useRef(saveProgress);
  saveProgressRef.current = saveProgress;
  const isPlayingRef = useRef(isPlaying);
  isPlayingRef.current = isPlaying;
  const lastTimeRef = useRef(0);
  const playbackStartedRef = useRef(false);
  const explicitSeekRef = useRef(false);
  const stoppedReportedRef = useRef(false);
  const reportedRef = useRef<{ sec: number; at: number } | null>(null);
  const resumeAppliedRef = useRef(false);
  const appliedSeekNonceRef = useRef<number | null>(seekRequest?.nonce ?? null);
  const pendingSeekRef = useRef<number | null>(null);
  const initialSeekSecRef = useRef<number | null>(seekRequest?.sec ?? null);
  const failuresRef = useRef(0);
  const refs = useMemo<ProgressRefs>(
    () => ({
      saveProgressRef, isPlayingRef, lastTimeRef, playbackStartedRef,
      explicitSeekRef, stoppedReportedRef, reportedRef, resumeAppliedRef,
      appliedSeekNonceRef, pendingSeekRef, initialSeekSecRef, failuresRef,
    }),
    []
  );
  refs.saveProgressRef.current = saveProgress;
  refs.isPlayingRef.current = isPlaying;
  return refs;
}

function useProgressSyncEffects(
  videoRef: RefObject<HTMLVideoElement | null>,
  refs: ProgressRefs,
  progressItemId: string | undefined,
  progressMediaSourceId: string | undefined,
  seekRequest: { sec: number; nonce: number; save?: boolean } | null,
  noteReported: (sec: number) => void
) {
  useEffect(() => {
    refs.resumeAppliedRef.current = false;
    refs.lastTimeRef.current = 0;
    refs.playbackStartedRef.current = false;
    refs.explicitSeekRef.current = false;
    refs.stoppedReportedRef.current = false;
    refs.pendingSeekRef.current = null;
    refs.reportedRef.current = null;
    refs.failuresRef.current = 0;
  }, [refs, progressItemId, progressMediaSourceId]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !seekRequest || !progressItemId) return;
    if (refs.appliedSeekNonceRef.current === seekRequest.nonce) return;
    refs.appliedSeekNonceRef.current = seekRequest.nonce;
    if (seekRequest.save !== false) refs.explicitSeekRef.current = true;
    refs.stoppedReportedRef.current = false;
    refs.lastTimeRef.current = seekRequest.sec;
    if (!refs.resumeAppliedRef.current) refs.initialSeekSecRef.current = seekRequest.sec;
    const isLoaded = video.readyState >= 1;
    if (isLoaded) video.currentTime = seekRequest.sec;
    refs.pendingSeekRef.current = isLoaded ? null : seekRequest.sec;
    if (seekRequest.save !== false && (seekRequest.sec > 1 || refs.playbackStartedRef.current)) {
      noteReported(seekRequest.sec);
      void refs.saveProgressRef
        .current({
          itemId: progressItemId,
          mediaSourceId: progressMediaSourceId || progressItemId,
          positionSec: seekRequest.sec,
          isPaused: !refs.isPlayingRef.current,
          stopped: false,
        })
        .catch(() => {});
    }
  }, [videoRef, refs, seekRequest, progressItemId, progressMediaSourceId, noteReported]);

  useEffect(() => {
    if (!progressItemId) return;
    const mediaSourceId = progressMediaSourceId || progressItemId;
    const send = (stopped: boolean, leavingPage = false) => {
      const report = {
        itemId: progressItemId,
        mediaSourceId,
        positionSec: refs.lastTimeRef.current,
        isPaused: !refs.isPlayingRef.current,
        stopped,
      };
      noteReported(report.positionSec);
      void refs.saveProgressRef.current(report, leavingPage).catch(() => {});
    };
    const handlePageHide = () => {
      if (!canFlushNow(refs)) return;
      refs.stoppedReportedRef.current = true;
      send(true, true);
    };
    const interval = setInterval(() => {
      if (refs.isPlayingRef.current && refs.lastTimeRef.current > 1) send(false);
    }, 8000);
    window.addEventListener('pagehide', handlePageHide);
    return () => {
      clearInterval(interval);
      window.removeEventListener('pagehide', handlePageHide);
      if (canFlushNow(refs)) {
        refs.stoppedReportedRef.current = true;
        send(true);
      }
    };
  }, [refs, progressItemId, progressMediaSourceId, noteReported]);
}

interface HandlerParams {
  playbackInfo: PlaybackInfo | null;
  playLock: string | null;
  refs: ProgressRefs;
  setBuffering: (val: boolean) => void;
  noteReported: (sec: number) => void;
  onPlayingStateChange: (playing: boolean) => void;
  onViewerPause?: (paused: boolean, position: number) => void;
  onLoadingChange?: (loading: boolean) => void;
  onTimeUpdate: (sec: number, itemId?: string) => void;
  onDurationChange: (sec: number, itemId?: string) => void;
  onBufferedChange: (pct: number, itemId?: string) => void;
  onEnded: (itemId?: string) => void;
}

function createVideoHandlers(p: HandlerParams) {
  const { playbackInfo, refs, setBuffering, noteReported, onLoadingChange, onPlayingStateChange } = p;
  return {
    onWaiting: () => {
      setBuffering(true);
      onLoadingChange?.(true);
    },
    onCanPlay: (e: SyntheticEvent<HTMLVideoElement>) => {
      setBuffering(false);
      onLoadingChange?.(false);
      if (refs.isPlayingRef.current && e.currentTarget.paused) {
        startPlaying(e.currentTarget, onPlayingStateChange);
      }
    },
    onSeeked: () => {
      setBuffering(false);
      onLoadingChange?.(false);
    },
    onPlaying: (e: SyntheticEvent<HTMLVideoElement>) => {
      // Media keys and Picture-in-Picture start the video without asking the room
      if (p.playLock && !refs.isPlayingRef.current) {
        e.currentTarget.pause();
        return;
      }
      refs.playbackStartedRef.current = true;
      refs.stoppedReportedRef.current = false;
      refs.failuresRef.current = 0;
      setBuffering(false);
      onLoadingChange?.(false);
      if (!refs.isPlayingRef.current && !e.currentTarget.paused) p.onViewerPause?.(false, e.currentTarget.currentTime);
      onPlayingStateChange(true);
    },
    onPause: (e: SyntheticEvent<HTMLVideoElement>) => {
      // Taking the source away also pauses, which is not the viewer
      if (e.currentTarget.readyState < 1) return;
      // The page itself first says that it is paused, and only then stops the video
      const isByViewer = refs.isPlayingRef.current && e.currentTarget.paused && !e.currentTarget.ended;
      if (isByViewer) p.onViewerPause?.(true, e.currentTarget.currentTime);
      onPlayingStateChange(false);
      if (!playbackInfo || e.currentTarget.ended || !canFlushNow(refs, e.currentTarget.currentTime)) return;
      refs.lastTimeRef.current = e.currentTarget.currentTime;
      noteReported(refs.lastTimeRef.current);
      void refs.saveProgressRef
        .current({
          itemId: playbackInfo.itemId,
          mediaSourceId: playbackInfo.mediaSourceId,
          positionSec: e.currentTarget.currentTime,
          isPaused: true,
          stopped: false,
        })
        .catch(() => {});
    },
    onLoadedMetadata: (e: SyntheticEvent<HTMLVideoElement>) => {
      const d = e.currentTarget.duration;
      if (playbackInfo && Number.isFinite(d) && d > 0) p.onDurationChange(d, playbackInfo.itemId);
    },
    onTimeUpdate: (e: SyntheticEvent<HTMLVideoElement>) => {
      const v = e.currentTarget;
      // Changing the quality or the audio empties the video, which says 0
      if (!playbackInfo || v.readyState < 1) return;
      refs.lastTimeRef.current = v.currentTime;
      if (v.currentTime > 1) refs.playbackStartedRef.current = true;
      p.onTimeUpdate(v.currentTime, playbackInfo.itemId);
      if (v.buffered.length > 0 && Number.isFinite(v.duration) && v.duration > 0) {
        const end = v.buffered.end(v.buffered.length - 1);
        p.onBufferedChange(Math.min(100, (end / v.duration) * 100), playbackInfo.itemId);
      }
    },
    onEnded: (e: SyntheticEvent<HTMLVideoElement>) => {
      if (!playbackInfo) return;
      const v = e.currentTarget;
      const endPos = Number.isFinite(v.duration) && v.duration > 0 ? v.duration : refs.lastTimeRef.current;
      refs.lastTimeRef.current = endPos;
      if (!refs.stoppedReportedRef.current) {
        refs.stoppedReportedRef.current = true;
        void refs.saveProgressRef.current({
          itemId: playbackInfo.itemId, mediaSourceId: playbackInfo.mediaSourceId,
          positionSec: endPos, isPaused: true, stopped: true,
        }).catch(() => {});
      }
      p.onEnded(playbackInfo.itemId);
    },
  };
}

export interface UseVideoProgressOptions {
  videoRef: RefObject<HTMLVideoElement | null>;
  playbackInfo: PlaybackInfo | null;
  isPlaying: boolean;
  playLock: string | null;
  seekRequest: { sec: number; nonce: number; save?: boolean } | null;
  saveProgress: SaveProgress;
  onPlayingStateChange: (playing: boolean) => void;
  /** Paused or started from outside the page: media keys, a headset or Picture-in-Picture. */
  onViewerPause?: (paused: boolean, position: number) => void;
  onLoadingChange?: (loading: boolean) => void;
  onTimeUpdate: (sec: number, itemId?: string) => void;
  onDurationChange: (sec: number, itemId?: string) => void;
  onBufferedChange: (pct: number, itemId?: string) => void;
  onEnded: (itemId?: string) => void;
}

export function useVideoProgress(options: UseVideoProgressOptions) {
  const [buffering, setBuffering] = useState(false);
  const refs = useProgressRefs(options.saveProgress, options.isPlaying, options.seekRequest);
  const progressItemId = options.playbackInfo?.itemId;
  const progressMediaSourceId = options.playbackInfo?.mediaSourceId;
  const onLoadingChangeRef = useRef(options.onLoadingChange);
  onLoadingChangeRef.current = options.onLoadingChange;
  useEffect(() => {
    void progressItemId;
    void progressMediaSourceId;
    return () => onLoadingChangeRef.current?.(false);
  }, [progressItemId, progressMediaSourceId]);
  const noteReported = useCallback((sec: number) => {
    refs.reportedRef.current = { sec, at: Date.now() };
  }, [refs.reportedRef]);

  useProgressSyncEffects(
    options.videoRef,
    refs,
    progressItemId,
    progressMediaSourceId,
    options.seekRequest,
    noteReported
  );

  const handlers = createVideoHandlers({
    playbackInfo: options.playbackInfo, playLock: options.playLock, refs, setBuffering, noteReported,
    onPlayingStateChange: options.onPlayingStateChange, onViewerPause: options.onViewerPause, onLoadingChange: options.onLoadingChange,
    onTimeUpdate: options.onTimeUpdate, onDurationChange: options.onDurationChange,
    onBufferedChange: options.onBufferedChange, onEnded: options.onEnded,
  });

  const streamRefs = useMemo(
    () => ({
      isPlayingRef: refs.isPlayingRef, lastTimeRef: refs.lastTimeRef,
      resumeAppliedRef: refs.resumeAppliedRef, pendingSeekRef: refs.pendingSeekRef,
      initialSeekSecRef: refs.initialSeekSecRef, reportedRef: refs.reportedRef,
      failuresRef: refs.failuresRef,
    }),
    [refs]
  );

  return { buffering, setBuffering, refs: streamRefs, handlers };
}
