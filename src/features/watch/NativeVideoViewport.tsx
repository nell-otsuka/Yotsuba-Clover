import type { RefObject } from 'react';
import { useEffect, useRef } from 'react';
import { useNativePlayer } from '../../hooks/useNativePlayer';
import type { NativePlayerBridge, NativeViewportRect } from '../../utils/nativePlayer';
import { LoadingSpinner, PlayError } from './VideoOverlayStates';
import type { VideoViewportProps } from './VideoViewport';
import { CenterPlayOverlay, EmptyVideoBackdrop } from './VideoViewport';

export interface NativeVideoViewportProps extends VideoViewportProps {
  bridge: NativePlayerBridge;
  isAnime: boolean;
  subtitleLanguages: string;
}

const HIDDEN_RECT: NativeViewportRect = {
  x: 0,
  y: 0,
  width: 0,
  height: 0,
  dpr: 1,
  visible: false,
};

function measureSlot(el: HTMLElement): NativeViewportRect {
  const rect = el.getBoundingClientRect();
  return {
    x: rect.left,
    y: rect.top,
    width: rect.width,
    height: rect.height,
    dpr: window.devicePixelRatio || 1,
    visible: rect.width > 0 && rect.height > 0,
  };
}

function useViewportRectSync(
  slotRef: RefObject<HTMLDivElement | null>,
  bridge: NativePlayerBridge,
  active: boolean,
  isFullscreen: boolean,
  theaterMode: boolean
): void {
  useEffect(() => {
    if (!active) {
      delete document.documentElement.dataset.nativeVideo;
      void Promise.resolve(bridge.setViewportRect(HIDDEN_RECT)).catch(() => {});
      return;
    }
    document.documentElement.dataset.nativeVideo = 'active';
    const send = () => {
      const el = slotRef.current;
      const next = el ? measureSlot(el) : HIDDEN_RECT;
      void Promise.resolve(bridge.setViewportRect(next)).catch(() => {});
    };
    send();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(send);
    if (observer && slotRef.current) observer.observe(slotRef.current);
    window.addEventListener('scroll', send, { passive: true });
    window.addEventListener('resize', send);
    window.visualViewport?.addEventListener('resize', send);
    return () => {
      observer?.disconnect();
      window.removeEventListener('scroll', send);
      window.removeEventListener('resize', send);
      window.visualViewport?.removeEventListener('resize', send);
      delete document.documentElement.dataset.nativeVideo;
      void Promise.resolve(bridge.setViewportRect(HIDDEN_RECT)).catch(() => {});
    };
  }, [slotRef, bridge, active, isFullscreen, theaterMode]);
}

function buildNativeOptions(props: NativeVideoViewportProps) {
  const { bridge, isAnime, subtitleLanguages, source, playback, subtitles, callbacks, refs } = props;
  return {
    bridge,
    playbackInfo: source.playbackInfo,
    loadingStream: source.loadingStream,
    selectedAudioIndex: source.selectedAudioIndex,
    isAnime,
    subtitleLanguages,
    callbacks,
    mpvPositionRef: refs?.mpvPositionRef,
    pipToggleRef: refs?.pipToggleRef,
    selectedSubtitle: subtitles.selectedSubtitle,
    subtitleSize: subtitles.subtitleSize,
    ...playback,
  };
}

export function NativeVideoViewport(props: NativeVideoViewportProps) {
  const { bridge, source, playback, callbacks } = props;
  const slotRef = useRef<HTMLDivElement | null>(null);
  const lastClickRef = useRef(0);
  const active = Boolean(source.playbackInfo);

  useViewportRectSync(slotRef, bridge, active, playback.isFullscreen, playback.theaterMode);
  const native = useNativePlayer(buildNativeOptions(props));

  const handleSurfaceClick = () => {
    if (playback.touch) return;
    const now = Date.now();
    if (now - lastClickRef.current < 260) return;
    lastClickRef.current = now;
    callbacks.onTogglePlay();
  };
  const handleSurfaceDoubleClick = () => {
    if (!playback.touch) callbacks.onToggleFullscreen();
  };

  if (!source.playbackInfo) {
    return (
      <EmptyVideoBackdrop
        source={source}
        playback={playback}
        onClick={handleSurfaceClick}
        onDoubleClick={handleSurfaceDoubleClick}
      />
    );
  }

  const showSpinner = source.loadingStream || (native.buffering && !native.playError);
  const showPlay =
    !playback.isPlaying && !native.playError && !native.buffering && !source.loadingStream && !playback.touch;

  return (
    <>
      <div
        ref={slotRef}
        data-native-video-slot="true"
        onClick={handleSurfaceClick}
        onDoubleClick={handleSurfaceDoubleClick}
        className="h-full w-full bg-transparent"
      />
      {showSpinner && <LoadingSpinner touch={playback.touch} />}
      {native.playError && !source.loadingStream && (
        <PlayError message={native.playError} onRetry={native.tryAgain} />
      )}
      {showPlay && (
        <CenterPlayOverlay
          playLock={playback.playLock}
          onClick={handleSurfaceClick}
          onDoubleClick={handleSurfaceDoubleClick}
        />
      )}
    </>
  );
}
