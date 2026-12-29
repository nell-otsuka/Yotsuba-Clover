import { useCallback, useEffect, useRef, useState } from 'react';
import type { MediaItem } from '../types';
import type { SkipEpisodeState, SkipKind, SkipRanges } from '../utils/skipSegments';
import { createSkipEpisodeState, markManualSeek } from '../utils/skipSegments';
import type { WatchProgressUpdate } from '../utils/watchProgress';

/**
 * What the parts of the player share about the video on screen: how far it is, where it should jump
 * and what was skipped. It is made first and knows none of them, so each one only reads what came before.
 */
export function useWatchSession(onWatchProgress: (item: MediaItem, update: WatchProgressUpdate) => void) {
  const [seekRequest, setSeekRequest] = useState<{ sec: number; nonce: number; save?: boolean } | null>(null);
  const [lastSkip, setLastSkip] = useState<{ kind: SkipKind; fromSec: number; toSec: number } | null>(null);
  const seekNonceRef = useRef(0);
  const scrubbingRef = useRef(false);
  /** Something was watched that the library does not know yet. */
  const progressDirtyRef = useRef(false);
  const latestProgressRef = useRef<{ item: MediaItem; update: WatchProgressUpdate } | null>(null);
  /** The video that was saved as finished before the player left it. */
  const savedFinishedIdRef = useRef<string | null>(null);
  const resumeClearedRef = useRef(false);
  /** Where the room is in a video that was opened for it and did not play yet. */
  const roomStartRef = useRef<{ itemId: string; sec: number } | null>(null);
  const skipStateRef = useRef<SkipEpisodeState>(createSkipEpisodeState());
  const skipRangesRef = useRef<SkipRanges>({});
  const onWatchProgressRef = useRef(onWatchProgress);
  onWatchProgressRef.current = onWatchProgress;

  const reportProgress = useCallback(() => {
    const latest = latestProgressRef.current;
    if (latest) onWatchProgressRef.current(latest.item, latest.update);
  }, []);

  const flushDirtyProgress = useCallback(() => {
    if (!progressDirtyRef.current) return;
    reportProgress();
    progressDirtyRef.current = false;
  }, [reportProgress]);

  // The library learns the last position whenever the player closes
  useEffect(() => flushDirtyProgress, [flushDirtyProgress]);

  const triggerSeek = useCallback((sec: number, save = true) => {
    progressDirtyRef.current = true;
    if (roomStartRef.current) roomStartRef.current.sec = sec;
    seekNonceRef.current += 1;
    setSeekRequest({ sec, nonce: seekNonceRef.current, save });
  }, []);

  /** The viewer or the room chose this position, so nothing is skipped there by itself. */
  const noteChosenPosition = useCallback((sec: number) => {
    resumeClearedRef.current = true;
    markManualSeek(skipStateRef.current, skipRangesRef.current, sec);
  }, []);

  const startAtZero = useCallback((itemId: string) => {
    roomStartRef.current = { itemId, sec: 0 };
  }, []);

  const resetForStream = useCallback((itemId: string | null, itemChanged: boolean) => {
    if (itemId && roomStartRef.current?.itemId !== itemId) roomStartRef.current = null;
    const roomStart = itemId ? roomStartRef.current : null;
    if (itemChanged) progressDirtyRef.current = false;
    if (savedFinishedIdRef.current === itemId) savedFinishedIdRef.current = null;
    skipStateRef.current = createSkipEpisodeState();
    resumeClearedRef.current = roomStart !== null;
    setLastSkip(null);
    if (roomStart) {
      seekNonceRef.current += 1;
      setSeekRequest({ sec: roomStart.sec, nonce: seekNonceRef.current, save: false });
    } else {
      setSeekRequest(null);
    }
  }, []);

  return {
    seekRequest, lastSkip, setLastSkip, scrubbingRef, progressDirtyRef, latestProgressRef,
    savedFinishedIdRef, resumeClearedRef, skipStateRef, skipRangesRef, roomStartRef,
    reportProgress, flushDirtyProgress, triggerSeek, noteChosenPosition, startAtZero, resetForStream,
  };
}

export type WatchSession = ReturnType<typeof useWatchSession>;
