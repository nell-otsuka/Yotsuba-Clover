import type { MutableRefObject } from 'react';
import { endedTooEarly } from '../utils/mpvSync';
import type { NativePlayerEvent, NativePlayerStateEvent } from '../utils/nativePlayer';
import { shouldFlushProgress } from '../utils/playbackHelpers';
import type { UseNativePlayerOptions } from './useNativePlayer';

export interface NativeRefs {
  generation: MutableRefObject<number>;
  openedGeneration: MutableRefObject<number>;
  lastTime: MutableRefObject<number>;
  duration: MutableRefObject<number>;
  nativePaused: MutableRefObject<boolean>;
  playbackStarted: MutableRefObject<boolean>;
  explicitSeek: MutableRefObject<boolean>;
  stoppedReported: MutableRefObject<boolean>;
  reported: MutableRefObject<{ sec: number; at: number } | null>;
  eofHandled: MutableRefObject<boolean>;
  appliedSeekNonce: MutableRefObject<number | null>;
  pendingSeek: MutableRefObject<number | null>;
  latest: MutableRefObject<UseNativePlayerOptions>;
}

export function isNativeOpened(refs: NativeRefs): boolean {
  return refs.openedGeneration.current === refs.generation.current && refs.generation.current > 0;
}

export function resetTrackingForOpen(refs: NativeRefs, durationSec: number): void {
  refs.lastTime.current = 0;
  refs.duration.current = durationSec;
  refs.nativePaused.current = true;
  refs.playbackStarted.current = false;
  refs.explicitSeek.current = false;
  refs.stoppedReported.current = false;
  refs.reported.current = null;
  refs.eofHandled.current = false;
}

export function sendNativeProgress(
  refs: NativeRefs,
  itemId: string,
  mediaSourceId: string,
  positionSec: number,
  stopped: boolean,
  leavingPage = false
): void {
  refs.reported.current = { sec: positionSec, at: Date.now() };
  void refs.latest.current.callbacks
    .saveProgress(
      {
        itemId,
        mediaSourceId,
        positionSec,
        isPaused: !refs.latest.current.isPlaying,
        stopped,
      },
      leavingPage
    )
    .catch(() => {});
}

export function canFlushNativeProgress(refs: NativeRefs): boolean {
  return shouldFlushProgress({
    positionSec: refs.lastTime.current,
    playbackStarted: refs.playbackStarted.current,
    explicitSeek: refs.explicitSeek.current,
    stoppedReported: refs.stoppedReported.current,
    reported: refs.reported.current,
  });
}

function handleStateEvent(
  refs: NativeRefs,
  state: NativePlayerStateEvent,
  setBuffering: (val: boolean) => void,
  setPlayError: (err: string | null) => void
): void {
  if (state.generation !== refs.generation.current) return;
  const opts = refs.latest.current;
  const itemId = opts.playbackInfo?.itemId;
  if (!state.paused && opts.playLock && !opts.isPlaying) {
    void Promise.resolve(opts.bridge.setPaused(true)).catch(() => {});
    return;
  }
  refs.nativePaused.current = state.paused;
  refs.lastTime.current = state.timeSec;
  if (!state.paused && !state.buffering) {
    refs.playbackStarted.current = true;
    refs.stoppedReported.current = false;
  }
  if (typeof state.durationSec === 'number' && state.durationSec > 0) {
    refs.duration.current = state.durationSec;
    opts.callbacks.onDurationChange(state.durationSec, itemId);
    if (typeof state.bufferedSec === 'number') {
      const pct = Math.min(100, Math.max(0, (state.bufferedSec / state.durationSec) * 100));
      opts.callbacks.onBufferedChange(pct, itemId);
    }
  }
  opts.callbacks.onTimeUpdate(state.timeSec, itemId);
  setBuffering(state.buffering);
  opts.callbacks.onLoadingChange?.(state.buffering);
  opts.callbacks.onSpinnerChange?.(state.buffering);
  if (state.error) {
    setPlayError(state.error);
    opts.callbacks.onFailedChange?.(true);
    return;
  }
  if (state.eof && !refs.eofHandled.current) {
    refs.eofHandled.current = true;
    if (refs.duration.current > 0 && endedTooEarly(state.timeSec, refs.duration.current)) {
      setPlayError('The Video Stopped Early');
      opts.callbacks.onFailedChange?.(true);
    } else {
      opts.callbacks.onEnded(itemId);
    }
  }
}

export function handleNativeEvent(
  refs: NativeRefs,
  event: NativePlayerEvent,
  setBuffering: (val: boolean) => void,
  setPlayError: (err: string | null) => void
): void {
  const opts = refs.latest.current;
  if (event.type === 'state') {
    handleStateEvent(refs, event.state, setBuffering, setPlayError);
  } else if (event.type === 'viewerPause') {
    if (!event.paused && opts.playLock) {
      void Promise.resolve(opts.bridge.setPaused(true)).catch(() => {});
      return;
    }
    refs.nativePaused.current = event.paused;
    refs.lastTime.current = event.positionSec;
    opts.callbacks.onViewerPause?.(event.paused, event.positionSec);
    opts.callbacks.onPlayingStateChange(!event.paused);
  } else if (event.type === 'pip') {
    opts.callbacks.onPipChange?.(event.inPip);
  }
}
