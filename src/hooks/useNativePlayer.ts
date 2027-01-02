import type { RefObject } from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { PlaybackInfo, PlaybackSubtitleTrack } from '../api/playbackApi';
import { playbackApi } from '../api/playbackApi';
import type { SubtitleSize } from '../types';
import { mpvTracks } from '../utils/mpvSync';
import type { NativePlayerBridge } from '../utils/nativePlayer';
import {
  buildNativeOpenRequest,
  resolveNativeSubtitleSpec,
  subtitleSizeToMpvScale,
} from '../utils/nativePlayer';
import { MIN_RESUME_SEC } from '../utils/skipSegments';
import type { NativeRefs } from './nativePlayerEvents';
import {
  canFlushNativeProgress,
  handleNativeEvent,
  isNativeOpened,
  resetTrackingForOpen,
  sendNativeProgress,
} from './nativePlayerEvents';
import type { SaveProgress } from './useWatchProgressSync';

export interface NativePlayerCallbacks {
  onPipChange?: (inPip: boolean) => void;
  onPlayingStateChange: (playing: boolean) => void;
  onViewerPause?: (paused: boolean, position: number) => void;
  onLoadingChange?: (loading: boolean) => void;
  onSpinnerChange?: (shown: boolean) => void;
  onFailedChange?: (failed: boolean) => void;
  onTimeUpdate: (sec: number, itemId?: string) => void;
  onDurationChange: (sec: number, itemId?: string) => void;
  onBufferedChange: (pct: number, itemId?: string) => void;
  onEnded: (itemId?: string) => void;
  saveProgress: SaveProgress;
}

export interface UseNativePlayerOptions {
  bridge: NativePlayerBridge;
  playbackInfo: PlaybackInfo | null;
  loadingStream: boolean;
  isPlaying: boolean;
  volume: number;
  muted: boolean;
  playbackRate: number;
  playLock: string | null;
  seekRequest: { sec: number; nonce: number; save?: boolean } | null;
  selectedAudioIndex?: number;
  selectedSubtitle: PlaybackSubtitleTrack | null;
  subtitleSize: SubtitleSize;
  isAnime: boolean;
  subtitleLanguages: string;
  callbacks: NativePlayerCallbacks;
  mpvPositionRef?: RefObject<(() => number) | null>;
  pipToggleRef?: RefObject<(() => void) | null>;
}

function useNativeRefs(options: UseNativePlayerOptions): NativeRefs {
  const generation = useRef(0);
  const openedGeneration = useRef(0);
  const lastTime = useRef(0);
  const duration = useRef(0);
  const nativePaused = useRef(true);
  const playbackStarted = useRef(false);
  const explicitSeek = useRef(false);
  const stoppedReported = useRef(false);
  const reported = useRef<{ sec: number; at: number } | null>(null);
  const eofHandled = useRef(false);
  const appliedSeekNonce = useRef<number | null>(options.seekRequest?.nonce ?? null);
  const pendingSeek = useRef<number | null>(options.seekRequest?.sec ?? null);
  const latest = useRef(options);
  latest.current = options;

  return useMemo(
    () => ({
      generation, openedGeneration, lastTime, duration, nativePaused, playbackStarted,
      explicitSeek, stoppedReported, reported, eofHandled, appliedSeekNonce, pendingSeek, latest,
    }),
    []
  );
}

function useNativeLifecycle(
  refs: NativeRefs,
  bridge: NativePlayerBridge,
  playbackInfo: PlaybackInfo | null,
  retryNonce: number,
  setBuffering: (val: boolean) => void,
  setPlayError: (err: string | null) => void
): void {
  const itemId = playbackInfo?.itemId;
  const mediaSourceId = playbackInfo?.mediaSourceId;

  useEffect(() => {
    const info = refs.latest.current.playbackInfo;
    if (!info || !itemId || !mediaSourceId) {
      refs.openedGeneration.current = 0;
      setPlayError(null);
      setBuffering(false);
      return;
    }
    const gen = ++refs.generation.current;
    refs.openedGeneration.current = 0;
    resetTrackingForOpen(refs, info.durationSec);
    setBuffering(true);
    setPlayError(null);
    refs.latest.current.callbacks.onFailedChange?.(false);
    refs.latest.current.callbacks.onSpinnerChange?.(true);

    let cancelled = false;
    void (async () => {
      try {
        const { streamPath } = await playbackApi.getNativeSource(itemId, mediaSourceId);
        if (cancelled || gen !== refs.generation.current) return;
        const opts = refs.latest.current;
        const pending = refs.pendingSeek.current;
        refs.pendingSeek.current = null;
        const startSec = pending ?? (info.resumeSec > MIN_RESUME_SEC ? info.resumeSec : 0);
        refs.lastTime.current = startSec;
        const req = buildNativeOpenRequest({
          generation: gen,
          origin: window.location.origin,
          streamPath,
          info,
          startSec,
          paused: !opts.isPlaying,
          volume: opts.volume,
          muted: opts.muted,
          speed: opts.playbackRate,
          isAnime: opts.isAnime,
          selectedAudioIndex: opts.selectedAudioIndex,
          selectedSubtitle: opts.selectedSubtitle,
          subtitleSize: opts.subtitleSize,
          subtitleLanguages: opts.subtitleLanguages,
        });
        await bridge.open(req);
        if (cancelled || gen !== refs.generation.current) return;
        refs.openedGeneration.current = gen;
        refs.nativePaused.current = req.paused;
        if (refs.pendingSeek.current !== null) {
          const deferred = refs.pendingSeek.current;
          refs.pendingSeek.current = null;
          void Promise.resolve(bridge.seek(deferred)).catch(() => {});
        }
      } catch {
        if (cancelled || gen !== refs.generation.current) return;
        setBuffering(false);
        setPlayError('Could Not Open the Video');
        refs.latest.current.callbacks.onLoadingChange?.(true);
        refs.latest.current.callbacks.onSpinnerChange?.(false);
        refs.latest.current.callbacks.onFailedChange?.(true);
      }
    })();

    return () => {
      cancelled = true;
      refs.openedGeneration.current = 0;
      void Promise.resolve(bridge.close()).catch(() => {});
    };
  }, [refs, bridge, itemId, mediaSourceId, retryNonce, setBuffering, setPlayError]);
}

function useNativeCommandSync(options: UseNativePlayerOptions, refs: NativeRefs): void {
  const {
    bridge, playbackInfo, isPlaying, volume, muted, playbackRate,
    selectedAudioIndex, selectedSubtitle, subtitleSize, seekRequest,
  } = options;
  const itemId = playbackInfo?.itemId;
  const mediaSourceId = playbackInfo?.mediaSourceId;

  useEffect(() => {
    if (!isNativeOpened(refs)) return;
    const paused = !isPlaying;
    if (paused === refs.nativePaused.current) return;
    refs.nativePaused.current = paused;
    void Promise.resolve(bridge.setPaused(paused)).catch(() => {});
  }, [bridge, isPlaying, refs]);

  useEffect(() => {
    if (isNativeOpened(refs)) void Promise.resolve(bridge.setSpeed(playbackRate)).catch(() => {});
  }, [bridge, playbackRate, refs]);

  useEffect(() => {
    if (isNativeOpened(refs)) void Promise.resolve(bridge.setVolume(volume, muted)).catch(() => {});
  }, [bridge, volume, muted, refs]);

  useEffect(() => {
    if (!isNativeOpened(refs) || !playbackInfo) return;
    const audioTrack = mpvTracks(playbackInfo, selectedAudioIndex, null).audioTrack ?? null;
    void Promise.resolve(bridge.setAudioTrack(audioTrack)).catch(() => {});
  }, [bridge, playbackInfo, selectedAudioIndex, refs]);

  useEffect(() => {
    if (!isNativeOpened(refs) || !playbackInfo) return;
    void Promise.resolve(
      bridge.setSubtitleTrack(resolveNativeSubtitleSpec(playbackInfo, selectedSubtitle))
    ).catch(() => {});
  }, [bridge, playbackInfo, selectedSubtitle, refs]);

  useEffect(() => {
    if (isNativeOpened(refs)) {
      void Promise.resolve(bridge.setSubtitleScale(subtitleSizeToMpvScale(subtitleSize))).catch(() => {});
    }
  }, [bridge, subtitleSize, refs]);

  useEffect(() => {
    if (!seekRequest || !itemId) return;
    if (refs.appliedSeekNonce.current === seekRequest.nonce) return;
    refs.appliedSeekNonce.current = seekRequest.nonce;
    if (seekRequest.save !== false) refs.explicitSeek.current = true;
    refs.stoppedReported.current = false;
    refs.lastTime.current = seekRequest.sec;
    if (isNativeOpened(refs)) void Promise.resolve(bridge.seek(seekRequest.sec)).catch(() => {});
    else refs.pendingSeek.current = seekRequest.sec;
    if (seekRequest.save !== false && (seekRequest.sec > 1 || refs.playbackStarted.current)) {
      sendNativeProgress(refs, itemId, mediaSourceId || itemId, seekRequest.sec, false);
    }
  }, [bridge, seekRequest, itemId, mediaSourceId, refs]);
}

function useNativeProgressFlush(refs: NativeRefs, playbackInfo: PlaybackInfo | null): void {
  const itemId = playbackInfo?.itemId;
  const mediaSourceId = playbackInfo?.mediaSourceId;

  useEffect(() => {
    if (!itemId) return;
    const srcId = mediaSourceId || itemId;
    const onPageHide = () => {
      if (!canFlushNativeProgress(refs)) return;
      refs.stoppedReported.current = true;
      sendNativeProgress(refs, itemId, srcId, refs.lastTime.current, true, true);
    };
    const timer = setInterval(() => {
      if (refs.latest.current.isPlaying && refs.lastTime.current > 1) {
        sendNativeProgress(refs, itemId, srcId, refs.lastTime.current, false);
      }
    }, 8000);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      clearInterval(timer);
      window.removeEventListener('pagehide', onPageHide);
      if (canFlushNativeProgress(refs)) {
        refs.stoppedReported.current = true;
        sendNativeProgress(refs, itemId, srcId, refs.lastTime.current, true);
      }
    };
  }, [refs, itemId, mediaSourceId]);
}

export function useNativePlayer(options: UseNativePlayerOptions) {
  const { bridge, playbackInfo, mpvPositionRef, pipToggleRef } = options;
  const refs = useNativeRefs(options);
  const [buffering, setBuffering] = useState(false);
  const [playError, setPlayError] = useState<string | null>(null);
  const [retryNonce, setRetryNonce] = useState(0);

  useEffect(
    () => bridge.subscribe((event) => handleNativeEvent(refs, event, setBuffering, setPlayError)),
    [bridge, refs]
  );

  useEffect(() => {
    if (mpvPositionRef) mpvPositionRef.current = () => refs.lastTime.current;
    if (pipToggleRef) {
      pipToggleRef.current = bridge.enterPip ? () => void Promise.resolve(bridge.enterPip?.()).catch(() => {}) : null;
    }
    return () => {
      if (mpvPositionRef) mpvPositionRef.current = null;
      if (pipToggleRef) pipToggleRef.current = null;
    };
  }, [bridge, mpvPositionRef, pipToggleRef, refs]);

  useNativeLifecycle(refs, bridge, playbackInfo, retryNonce, setBuffering, setPlayError);
  useNativeCommandSync(options, refs);
  useNativeProgressFlush(refs, playbackInfo);

  const tryAgain = useCallback(() => setRetryNonce((n) => n + 1), []);
  return { buffering, playError, tryAgain };
}
