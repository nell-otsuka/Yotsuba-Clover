import { useCallback, useEffect, useRef, useState } from 'react';
import { useClickOutside } from './useClickOutside';
import { useEscapeKey } from './useEscapeKey';
import { useOneColumn, useTouchDevice } from './useMediaQuery';

export type WatchMenuId = 'sub' | 'audio' | 'settings' | 'anilist' | null;

function useControlsVisibility() {
  const hideControlsTimerRef = useRef<number | null>(null);
  const isPlayingRef = useRef(false);
  const [mouseActive, setMouseActive] = useState(true);
  const [controlsHovered, setControlsHovered] = useState(false);

  const bumpControlsVisibility = useCallback(() => {
    setMouseActive(true);
    if (hideControlsTimerRef.current !== null) window.clearTimeout(hideControlsTimerRef.current);
    hideControlsTimerRef.current = window.setTimeout(() => {
      // A paused video keeps its Play button on screen
      if (isPlayingRef.current) setMouseActive(false);
    }, 2500);
  }, []);

  const syncPlayingVisibility = useCallback(
    (isPlaying: boolean) => {
      isPlayingRef.current = isPlaying;
      if (!isPlaying) {
        setMouseActive(true);
        if (hideControlsTimerRef.current !== null) window.clearTimeout(hideControlsTimerRef.current);
        return undefined;
      }
      bumpControlsVisibility();
      return () => {
        if (hideControlsTimerRef.current !== null) window.clearTimeout(hideControlsTimerRef.current);
      };
    },
    [bumpControlsVisibility]
  );

  return {
    mouseActive,
    setMouseActive,
    controlsHovered,
    setControlsHovered,
    bumpControlsVisibility,
    syncPlayingVisibility,
  };
}

function useMpvToggleState(startInMpv: boolean) {
  const [inMpv, setInMpv] = useState(startInMpv);
  const userChoseWebRef = useRef(false);
  const prevStartInMpvRef = useRef(startInMpv);
  const startInMpvRef = useRef(startInMpv);
  startInMpvRef.current = startInMpv;

  useEffect(() => {
    const wasStartInMpv = prevStartInMpvRef.current;
    prevStartInMpvRef.current = startInMpv;
    if (!wasStartInMpv && startInMpv && !userChoseWebRef.current) setInMpv(true);
  }, [startInMpv]);

  const resetMpvForItem = useCallback(() => {
    userChoseWebRef.current = false;
    setInMpv(startInMpvRef.current);
  }, []);

  const openMpv = useCallback(() => {
    userChoseWebRef.current = false;
    setInMpv(true);
  }, []);

  return { inMpv, setInMpv, userChoseWebRef, resetMpvForItem, openMpv };
}

export function useWatchControls(startInMpv: boolean) {
  const touch = useTouchDevice();
  const oneColumn = useOneColumn();
  const playerRef = useRef<HTMLDivElement>(null);
  const playerMenusRef = useRef<HTMLDivElement>(null);
  const videoElementRef = useRef<HTMLVideoElement | null>(null);
  const pipToggleRef = useRef<(() => void) | null>(null);
  const mpvPositionRef = useRef<(() => number) | null>(null);
  const roomRef = useRef<HTMLElement>(null);

  const [openMenu, setOpenMenu] = useState<WatchMenuId>(null);
  const [spinnerShown, setSpinnerShown] = useState(false);
  const [videoFailed, setVideoFailed] = useState(false);
  const [inPip, setInPip] = useState(false);
  const [playerHeight, setPlayerHeight] = useState(0);

  const visibility = useControlsVisibility();
  const mpv = useMpvToggleState(startInMpv);

  useClickOutside([playerMenusRef], Boolean(openMenu) && !touch, () => setOpenMenu(null));
  useEscapeKey(Boolean(openMenu), () => setOpenMenu(null));

  // The room is fixed right under the player on phones
  useEffect(() => {
    const frame = playerRef.current;
    if (!frame) return;
    const observer = new ResizeObserver(() => setPlayerHeight(frame.offsetHeight));
    observer.observe(frame);
    return () => observer.disconnect();
  }, []);

  return {
    touch,
    oneColumn,
    playerRef,
    playerMenusRef,
    videoElementRef,
    pipToggleRef,
    mpvPositionRef,
    roomRef,
    openMenu,
    setOpenMenu,
    spinnerShown,
    setSpinnerShown,
    videoFailed,
    setVideoFailed,
    inPip,
    setInPip,
    playerHeight,
    ...visibility,
    ...mpv,
  };
}
