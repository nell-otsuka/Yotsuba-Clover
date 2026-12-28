import type { MutableRefObject, RefObject } from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { PlaybackInfo, PlaybackSubtitleTrack } from '../api/playbackApi';
import { playbackApi } from '../api/playbackApi';
import {
  browserSupportsHevc,
  buildHlsUrlWithAudio,
  canDirectPlayInBrowser,
  describeFailure,
} from '../utils/playbackHelpers';
import { MIN_RESUME_SEC } from '../utils/skipSegments';
import { ORIGINAL_QUALITY } from '../utils/videoQuality';
import { startPlaying } from './useVideoElementSync';
import {
  attachDirectStream,
  attachHlsOrFileStream,
  resolveInitialResume,
  STREAM_RETRIES,
  STREAM_RETRY_MS,
} from './videoStreamAttach';

export interface VideoStreamRefs {
  isPlayingRef: MutableRefObject<boolean>;
  lastTimeRef: MutableRefObject<number>;
  resumeAppliedRef: MutableRefObject<boolean>;
  pendingSeekRef: MutableRefObject<number | null>;
  initialSeekSecRef: MutableRefObject<number | null>;
  reportedRef: MutableRefObject<{ sec: number; at: number } | null>;
  failuresRef: MutableRefObject<number>;
}

export interface UseVideoStreamOptions {
  videoRef: RefObject<HTMLVideoElement | null>;
  playbackInfo: PlaybackInfo | null;
  loadingStream: boolean;
  isPlaying: boolean;
  touch: boolean;
  buffering: boolean;
  setBuffering: (val: boolean) => void;
  selectedAudioIndex?: number;
  quality: string;
  selectedSubtitle: PlaybackSubtitleTrack | null;
  refs: VideoStreamRefs;
  onPlayingStateChange: (playing: boolean) => void;
  onLoadingChange?: (loading: boolean) => void;
  onSpinnerChange?: (shown: boolean) => void;
  onFailedChange?: (failed: boolean) => void;
}

function createResumeHandler(
  video: HTMLVideoElement,
  resumePosition: number,
  refs: VideoStreamRefs,
  onPlayingStateChangeRef: MutableRefObject<(playing: boolean) => void>,
  setBuffering: (val: boolean) => void
) {
  return () => {
    setBuffering(false);
    const pendingSeek = refs.pendingSeekRef.current;
    refs.pendingSeekRef.current = null;
    if (pendingSeek !== null) {
      video.currentTime = pendingSeek;
    } else if (resumePosition > MIN_RESUME_SEC && (!Number.isFinite(video.duration) || resumePosition < video.duration - 5)) {
      video.currentTime = resumePosition;
    }
    if (refs.isPlayingRef.current) startPlaying(video, onPlayingStateChangeRef.current);
  };
}

function useStreamAttachment(
  options: UseVideoStreamOptions,
  hlsUrl: string | null,
  shouldDirectPlay: boolean,
  hevcOk: boolean,
  onForceHls: () => void,
  onDisableHevcHls: () => void
) {
  const { videoRef, playbackInfo, setBuffering, refs } = options;
  const [playError, setPlayError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const playbackInfoRef = useRef(playbackInfo);
  playbackInfoRef.current = playbackInfo;
  const hevcOkRef = useRef(hevcOk);
  hevcOkRef.current = hevcOk;
  const onPlayingStateChangeRef = useRef(options.onPlayingStateChange);
  onPlayingStateChangeRef.current = options.onPlayingStateChange;
  const onLoadingChangeRef = useRef(options.onLoadingChange);
  onLoadingChangeRef.current = options.onLoadingChange;
  const playbackItemId = playbackInfo?.itemId;

  useEffect(() => {
    const video = videoRef.current;
    const info = playbackInfoRef.current;
    if (!info) setPlayError(null);
    if (!video || !info || !hlsUrl || !playbackItemId) return;
    const resumePosition = resolveInitialResume(
      info, refs.resumeAppliedRef, refs.initialSeekSecRef, refs.lastTimeRef, refs.reportedRef, refs.pendingSeekRef
    );
    let retryTimer: number | undefined;
    let hasRetried = false;
    setBuffering(true);
    setPlayError(null);
    const fail = (status?: number) => {
      setBuffering(false);
      setPlayError(describeFailure(status));
      onLoadingChangeRef.current?.(true);
    };
    const retry = (status?: number) => {
      // Every attempt gets one follow-up, however many errors it reports
      if (hasRetried) return;
      hasRetried = true;
      if (status === 401) void playbackApi.getInfo(info.itemId).catch(() => {});
      const isAnswer = status !== undefined && status >= 400 && status < 500;
      if (isAnswer || refs.failuresRef.current >= STREAM_RETRIES) return fail(status);
      refs.failuresRef.current += 1;
      setBuffering(true);
      window.clearTimeout(retryTimer);
      retryTimer = window.setTimeout(() => setAttempt((n) => n + 1), STREAM_RETRY_MS);
    };
    const applyResumeAndPlay = createResumeHandler(video, resumePosition, refs, onPlayingStateChangeRef, setBuffering);
    const ctx = {
      video, playbackInfo: info, hlsUrl, resumePosition,
      hevcOk: hevcOkRef.current, isPlayingRef: refs.isPlayingRef,
      pendingSeekRef: refs.pendingSeekRef, onPlayingStateChangeRef,
      setBuffering, onForceHls, onDisableHevcHls,
    };
    const detach = shouldDirectPlay
      ? attachDirectStream(ctx, retry, applyResumeAndPlay)
      : attachHlsOrFileStream(ctx, fail, retry, applyResumeAndPlay);
    return () => { window.clearTimeout(retryTimer); detach(); };
  }, [videoRef, playbackItemId, hlsUrl, shouldDirectPlay, attempt, setBuffering, refs, onForceHls, onDisableHevcHls]);

  const tryAgain = useCallback(() => {
    refs.failuresRef.current = 0;
    setAttempt((n) => n + 1);
  }, [refs]);

  useEffect(() => {
    if (!playError) return;
    window.addEventListener('online', tryAgain);
    return () => window.removeEventListener('online', tryAgain);
  }, [playError, tryAgain]);

  return { playError, tryAgain };
}

export function useVideoStream(options: UseVideoStreamOptions) {
  const {
    playbackInfo,
    loadingStream,
    isPlaying,
    touch,
    buffering,
    selectedAudioIndex,
    quality,
    selectedSubtitle,
    onFailedChange,
    onSpinnerChange,
  } = options;
  // Kept with the file they are about, so the next one starts without them
  const sourceKey = `${playbackInfo?.itemId}:${playbackInfo?.mediaSourceId}`;
  const [forcedHlsKey, setForcedHlsKey] = useState<string | null>(null);
  const [noHevcKey, setNoHevcKey] = useState<string | null>(null);
  const forceHls = forcedHlsKey === sourceKey;
  const disableHevcHls = noHevcKey === sourceKey;
  const onForceHls = useCallback(() => setForcedHlsKey(sourceKey), [sourceKey]);
  const onDisableHevcHls = useCallback(() => setNoHevcKey(sourceKey), [sourceKey]);
  const hevcOk = !disableHevcHls && browserSupportsHevc(playbackInfo?.videoBitDepth || 8);
  const shouldDirectPlay =
    Boolean(playbackInfo) &&
    !forceHls &&
    !selectedSubtitle?.isPicture &&
    quality === ORIGINAL_QUALITY &&
    canDirectPlayInBrowser(playbackInfo!, selectedAudioIndex, hevcOk);
  const hlsUrl = playbackInfo
    ? buildHlsUrlWithAudio(
        playbackInfo.hlsBaseUrl,
        selectedAudioIndex,
        hevcOk,
        quality,
        selectedSubtitle?.isPicture ? selectedSubtitle.index : undefined
      )
    : null;

  const { playError, tryAgain } = useStreamAttachment(
    options,
    hlsUrl,
    shouldDirectPlay,
    hevcOk,
    onForceHls,
    onDisableHevcHls
  );

  // A paused video on a phone can stay unloaded until Play is pressed, so Play must be there
  const showSpinner =
    loadingStream || (Boolean(playbackInfo) && !playError && buffering && (isPlaying || !touch));
  useEffect(() => onFailedChange?.(playError !== null), [playError, onFailedChange]);
  useEffect(() => onSpinnerChange?.(showSpinner), [showSpinner, onSpinnerChange]);

  return { playError, showSpinner, tryAgain, hlsUrl, shouldDirectPlay };
}
