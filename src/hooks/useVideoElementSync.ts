import type { RefObject } from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';

/** Plays, or shows Play again when the browser refuses. Changing the source also ends a play
 *  request, and one that cannot be played is replaced, but the new source goes on playing. */
export function startPlaying(
  video: HTMLVideoElement,
  onPlayingStateChange: (playing: boolean) => void
) {
  video.play().catch((err: unknown) => {
    const isSourceOver =
      err instanceof DOMException &&
      (err.name === 'AbortError' || err.name === 'NotSupportedError');
    if (!isSourceOver) onPlayingStateChange(false);
  });
}

function useSurfaceClickHandlers(onTogglePlay: () => void, onToggleFullscreen: () => void) {
  const clickTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (clickTimerRef.current !== null) window.clearTimeout(clickTimerRef.current);
    };
  }, []);

  // Single-click = play/pause, Double-click = fullscreen (zero pause flash)
  const handleSurfaceClick = useCallback(() => {
    if (clickTimerRef.current !== null) {
      window.clearTimeout(clickTimerRef.current);
      clickTimerRef.current = null;
      return;
    }
    clickTimerRef.current = window.setTimeout(() => {
      clickTimerRef.current = null;
      onTogglePlay();
    }, 200);
  }, [onTogglePlay]);

  const handleSurfaceDoubleClick = useCallback(() => {
    if (clickTimerRef.current !== null) {
      window.clearTimeout(clickTimerRef.current);
      clickTimerRef.current = null;
    }
    onToggleFullscreen();
  }, [onToggleFullscreen]);

  return { handleSurfaceClick, handleSurfaceDoubleClick };
}

function useVideoPipSync(
  videoRef: RefObject<HTMLVideoElement | null>,
  hasVideo: boolean,
  pipToggleRef?: RefObject<(() => void) | null>,
  onPipChange?: (inPip: boolean) => void
) {
  const [inPip, setInPip] = useState(false);
  const onPipChangeRef = useRef(onPipChange);
  onPipChangeRef.current = onPipChange;

  const togglePip = useCallback(async () => {
    const video = videoRef.current;
    if (!video || !document.pictureInPictureEnabled) return;
    try {
      if (document.pictureInPictureElement === video) {
        await document.exitPictureInPicture();
      } else {
        await video.requestPictureInPicture();
      }
    } catch {
      // Ignore cancelled or blocked PiP requests
    }
  }, [videoRef]);

  useEffect(() => {
    if (!pipToggleRef) return;
    pipToggleRef.current = () => void togglePip();
    return () => {
      pipToggleRef.current = null;
    };
  }, [pipToggleRef, togglePip]);

  useEffect(() => {
    onPipChangeRef.current?.(inPip);
  }, [inPip]);

  // Track standard browser Picture-in-Picture state across episode switches and track refreshes
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !hasVideo) {
      setInPip(false);
      return;
    }
    setInPip(document.pictureInPictureElement === video);
    const onEnter = () => setInPip(true);
    const onLeave = () => setInPip(false);
    video.addEventListener('enterpictureinpicture', onEnter);
    video.addEventListener('leavepictureinpicture', onLeave);
    return () => {
      video.removeEventListener('enterpictureinpicture', onEnter);
      video.removeEventListener('leavepictureinpicture', onLeave);
      setInPip(false);
    };
  }, [videoRef, hasVideo]);

  return inPip;
}

export interface UseVideoElementSyncOptions {
  videoRef: RefObject<HTMLVideoElement | null>;
  hasVideo: boolean;
  isPlaying: boolean;
  volume: number;
  muted: boolean;
  playbackRate: number;
  hlsUrl: string | null;
  shouldDirectPlay: boolean;
  pipToggleRef?: RefObject<(() => void) | null>;
  onPipChange?: (inPip: boolean) => void;
  onTogglePlay: () => void;
  onToggleFullscreen: () => void;
  onPlayingStateChange: (playing: boolean) => void;
}

export function useVideoElementSync(options: UseVideoElementSyncOptions) {
  const {
    videoRef,
    hasVideo,
    isPlaying,
    volume,
    muted,
    playbackRate,
    hlsUrl,
    shouldDirectPlay,
    pipToggleRef,
    onPipChange,
    onTogglePlay,
    onToggleFullscreen,
    onPlayingStateChange,
  } = options;

  const { handleSurfaceClick, handleSurfaceDoubleClick } = useSurfaceClickHandlers(
    onTogglePlay,
    onToggleFullscreen
  );
  const inPip = useVideoPipSync(videoRef, hasVideo, pipToggleRef, onPipChange);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !hasVideo) return;
    if (isPlaying && video.paused) startPlaying(video, onPlayingStateChange);
    else if (!isPlaying && !video.paused) video.pause();
  }, [videoRef, isPlaying, hasVideo, onPlayingStateChange]);

  // Volume, mute and speed, also for a video element that was just created or got a new source.
  // Loading a source resets the speed to defaultPlaybackRate, so that is set too.
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    video.volume = Math.max(0, Math.min(1, volume / 100));
    video.muted = muted;
    video.defaultPlaybackRate = playbackRate;
    video.playbackRate = playbackRate;
  }, [videoRef, volume, muted, playbackRate, hasVideo, hlsUrl, shouldDirectPlay]);

  return { inPip, handleSurfaceClick, handleSurfaceDoubleClick };
}
