import { RefObject, useCallback, useEffect, useRef, useState } from 'react';
import { lockLandscape, onPhoneTurned } from './useFullscreenContainer';
import { isTouchDevice } from './useMediaQuery';
import type { MediaItem, UserAccount } from '../types';
import {
  clampVolume,
  loadPlayerVolume,
  resolvePlaybackRate,
  savePlayerVolume,
} from '../utils/playerVolume';
import {
  isTauriFullscreen,
  isTauriRuntime,
  setTauriFullscreen,
  toggleTauriFullscreen,
} from '../utils/tauriDesktop';
import { hasEscapeHandlers, useEscapeKey } from './useEscapeKey';

export const PLAYBACK_SPEEDS = [0.75, 1, 1.25, 1.5, 2];
const NORMAL_SPEED_IDX = 1;
const SPACE_HOLD_MS = 220;

interface UsePlayerOptions {
  item: MediaItem;
  currentUser: UserAccount;
  durationSec: number;
  initialTimeSec: number;
  /** Changes when the active episode changes so position resets without reacting to async metadata. */
  episodeKey?: string;
  /** The watch party's speed while in one; it locks the speed controls. */
  syncRate?: number | null;
  playerRef: RefObject<HTMLDivElement | null>;
  onKeyboardSeek?: (sec: number) => void;
  onKeyboardTogglePlay?: () => void;
  onBeforeEscape?: () => boolean;
  onUpdateProfile?: (patch: Partial<UserAccount>) => void;
}

export function shouldIgnorePlayerShortcut(target: EventTarget | null): boolean {
  if (typeof document !== 'undefined' && document.querySelector?.('[aria-modal="true"]')) {
    return true;
  }
  const el = target as HTMLElement | null;
  if (!el) return false;
  const tag = el.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable) {
    return true;
  }
  if (
    typeof el.closest === 'function' &&
    el.closest('[role="slider"], [role="menu"], [role="listbox"]')
  ) {
    return true;
  }
  return false;
}

export function usePlayer({
  item,
  currentUser,
  durationSec,
  initialTimeSec,
  episodeKey,
  syncRate = null,
  playerRef,
  onKeyboardSeek,
  onKeyboardTogglePlay,
  onBeforeEscape,
  onUpdateProfile,
}: UsePlayerOptions) {
  const [isPlaying, setIsPlaying] = useState(currentUser.autoPlay);
  const [currentTime, setCurrentTime] = useState(initialTimeSec);
  const currentTimeRef = useRef(currentTime);
  currentTimeRef.current = currentTime;
  const [initialVol] = useState(() => loadPlayerVolume());
  const [volume, setVolume] = useState(initialVol.volume);
  const [muted, setMuted] = useState(initialVol.muted);
  const [speedIdx, setSpeedIdx] = useState(NORMAL_SPEED_IDX);
  const [isBoosted, setIsBoosted] = useState(false);
  const [theaterMode, setTheaterMode] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const autoPlay = currentUser.autoPlay;
  const autoSkipSegments = currentUser.autoSkipSegments;
  const skipRecaps = currentUser.skipRecaps;
  const autoNext = currentUser.autoNext;

  const isPlayingRef = useRef(isPlaying);
  isPlayingRef.current = isPlaying;
  const speedLocked = syncRate !== null;
  const speedLockedRef = useRef(speedLocked);
  speedLockedRef.current = speedLocked;
  const togglePlayCbRef = useRef(onKeyboardTogglePlay);
  togglePlayCbRef.current = onKeyboardTogglePlay;
  // Kept in refs so the keyboard listener is not restarted, which would drop a held Space
  const keyboardSeekRef = useRef(onKeyboardSeek);
  keyboardSeekRef.current = onKeyboardSeek;
  const durationRef = useRef(durationSec);
  durationRef.current = durationSec;
  const beforeEscapeRef = useRef(onBeforeEscape);
  beforeEscapeRef.current = onBeforeEscape;
  const onUpdateProfileRef = useRef(onUpdateProfile);
  onUpdateProfileRef.current = onUpdateProfile;
  const prefValuesRef = useRef({ autoSkipSegments, skipRecaps, autoNext });
  prefValuesRef.current = { autoSkipSegments, skipRecaps, autoNext };

  // Persist volume & muted state across episodes, titles, and reloads
  useEffect(() => {
    savePlayerVolume({ volume, muted });
  }, [volume, muted]);

  // Reset speed to 1x and cancel temporary 2x boost while Syncplay is connected
  useEffect(() => {
    if (!speedLocked) return;
    setSpeedIdx(NORMAL_SPEED_IDX);
    setIsBoosted(false);
  }, [speedLocked]);

  // Cancel 2x boost if playback pauses
  useEffect(() => {
    if (!isPlaying) setIsBoosted(false);
  }, [isPlaying]);

  const resolvedEpisodeKey = episodeKey ?? item.id;
  const initialTimeSecRef = useRef(initialTimeSec);
  initialTimeSecRef.current = initialTimeSec;
  const userDefaultsRef = useRef({
    autoPlay: currentUser.autoPlay,
    autoNext: currentUser.autoNext,
  });
  userDefaultsRef.current = {
    autoPlay: currentUser.autoPlay,
    autoNext: currentUser.autoNext,
  };
  const prevResetRef = useRef({
    itemId: item.id,
    userId: currentUser.id,
    episodeKey: resolvedEpisodeKey,
  });

  // Reset only when switching titles, users, or episodes (not when async playbackInfo resolves)
  useEffect(() => {
    const prev = prevResetRef.current;
    const itemOrUserChanged = prev.itemId !== item.id || prev.userId !== currentUser.id;
    const episodeChanged = prev.episodeKey !== resolvedEpisodeKey;
    prevResetRef.current = {
      itemId: item.id,
      userId: currentUser.id,
      episodeKey: resolvedEpisodeKey,
    };
    if (!itemOrUserChanged && !episodeChanged) return;
    setCurrentTime(initialTimeSecRef.current);
    if (itemOrUserChanged) {
      setIsPlaying(userDefaultsRef.current.autoPlay);
    }
  }, [item.id, currentUser.id, resolvedEpisodeKey]);

  const playbackRate = resolvePlaybackRate({
    selectedRate: PLAYBACK_SPEEDS[speedIdx] ?? 1,
    isBoosted,
    syncRate,
  });

  const toggleFullscreen = useCallback(() => {
    if (isTauriRuntime()) {
      void toggleTauriFullscreen()
        .then((nextFs) => setIsFullscreen(nextFs))
        .catch(() => {});
      return;
    }
    if (!document.fullscreenElement) {
      const player = playerRef.current;
      if (player?.requestFullscreen) {
        player
          .requestFullscreen()
          .then(() => (isTouchDevice() ? lockLandscape() : undefined))
          .catch(() => {});
      } else {
        // iPhones only show the video itself in fullscreen
        player
          ?.querySelector<HTMLVideoElement & { webkitEnterFullscreen?: () => void }>('video')
          ?.webkitEnterFullscreen?.();
      }
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  }, [playerRef]);

  // Turning a phone on its side opens fullscreen, turning it back leaves
  useEffect(
    () =>
      onPhoneTurned((landscape) => {
        if (!landscape && document.fullscreenElement) {
          document.exitFullscreen().catch(() => {});
        } else if (landscape && !document.fullscreenElement && isPlayingRef.current) {
          playerRef.current?.requestFullscreen?.().catch(() => {});
        }
      }),
    [playerRef]
  );

  const isFullscreenRef = useRef(isFullscreen);
  isFullscreenRef.current = isFullscreen;

  useEffect(() => {
    const onFs = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);

  useEffect(() => {
    if (!isTauriRuntime()) return;
    let active = true;
    const syncFs = () => {
      void isTauriFullscreen()
        .then((actual) => {
          if (active) setIsFullscreen(actual);
        })
        .catch(() => {});
    };
    syncFs();
    window.addEventListener('resize', syncFs);
    window.addEventListener('focus', syncFs);
    return () => {
      active = false;
      window.removeEventListener('resize', syncFs);
      window.removeEventListener('focus', syncFs);
    };
  }, []);

  useEffect(() => {
    if (!isTauriRuntime()) return;
    return () => {
      if (isFullscreenRef.current) {
        void setTauriFullscreen(false).catch(() => {});
      }
    };
  }, []);

  useEscapeKey(isFullscreen && isTauriRuntime(), () => {
    void setTauriFullscreen(false)
      .then(() => setIsFullscreen(false))
      .catch(() => {});
  });

  // Cinema keyboard shortcuts (including hold-Space for temporary 2x playback speed)
  useEffect(() => {
    let spaceDown = false;
    let spaceHeldBoost = false;
    // Space started playback on press, so letting go must not pause it again
    let playedOnPress = false;
    let holdTimer: number | null = null;

    const clearSpaceHold = () => {
      if (holdTimer !== null) {
        window.clearTimeout(holdTimer);
        holdTimer = null;
      }
      if (spaceHeldBoost) {
        spaceHeldBoost = false;
        setIsBoosted(false);
      }
      spaceDown = false;
      playedOnPress = false;
    };

    const triggerTogglePlay = () => {
      if (togglePlayCbRef.current) {
        togglePlayCbRef.current();
      } else {
        setIsPlaying((p) => !p);
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (hasEscapeHandlers()) return;
        if (beforeEscapeRef.current?.()) {
          e.preventDefault();
          e.stopPropagation();
          return;
        }
      }
      if (shouldIgnorePlayerShortcut(e.target)) return;
      // Those belong to the browser, like Ctrl+F or Alt+Left
      if (e.ctrlKey || e.altKey || e.metaKey) return;
      if (e.code === 'Space') {
        e.preventDefault();
        if (e.repeat) return;

        // Locked in Syncplay there is no 2x, so Space only toggles play and pause
        if (speedLockedRef.current) {
          triggerTogglePlay();
          return;
        }

        // When paused, play right away; holding on still speeds up like when playing
        playedOnPress = !isPlayingRef.current;
        if (playedOnPress) triggerTogglePlay();

        spaceDown = true;
        spaceHeldBoost = false;
        holdTimer = window.setTimeout(() => {
          holdTimer = null;
          if (!spaceDown || !isPlayingRef.current || speedLockedRef.current) return;
          spaceHeldBoost = true;
          setIsBoosted(true);
        }, SPACE_HOLD_MS);
        return;
      }

      if (e.key.toLowerCase() === 'k') {
        e.preventDefault();
        triggerTogglePlay();
      } else if (e.key.toLowerCase() === 'm') {
        setMuted((m) => !m);
      } else if (e.key.toLowerCase() === 't') {
        setTheaterMode((v) => !v);
      } else if (e.key.toLowerCase() === 'f') {
        toggleFullscreen();
      } else if (e.key === 'ArrowRight' || e.key.toLowerCase() === 'l') {
        const next =
          durationRef.current > 0
            ? Math.min(durationRef.current, currentTimeRef.current + 10)
            : currentTimeRef.current + 10;
        setCurrentTime(next);
        keyboardSeekRef.current?.(next);
      } else if (e.key === 'ArrowLeft' || e.key.toLowerCase() === 'j') {
        const next = Math.max(0, currentTimeRef.current - 10);
        setCurrentTime(next);
        keyboardSeekRef.current?.(next);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setVolume((v) => Math.min(100, v + 5));
        setMuted(false);
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setVolume((v) => {
          const next = Math.max(0, v - 5);
          if (next === 0) setMuted(true);
          return next;
        });
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || !spaceDown) return;
      e.preventDefault();
      if (holdTimer !== null) {
        window.clearTimeout(holdTimer);
        holdTimer = null;
      }
      const wasBoost = spaceHeldBoost;
      spaceDown = false;
      spaceHeldBoost = false;
      if (wasBoost) {
        setIsBoosted(false);
      } else if (!playedOnPress) {
        triggerTogglePlay();
      }
      playedOnPress = false;
    };

    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('keyup', onKeyUp, true);
    window.addEventListener('blur', clearSpaceHold);
    document.addEventListener('visibilitychange', clearSpaceHold);
    return () => {
      clearSpaceHold();
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('keyup', onKeyUp, true);
      window.removeEventListener('blur', clearSpaceHold);
      document.removeEventListener('visibilitychange', clearSpaceHold);
    };
  }, [toggleFullscreen]);

  const setVolumeSafe = useCallback((nextVol: number) => {
    const clamped = clampVolume(nextVol);
    setVolume(clamped);
    if (clamped > 0) setMuted(false);
    if (clamped === 0) setMuted(true);
  }, []);

  const setSpeedIdxSafe = useCallback((nextIdx: number) => {
    if (speedLockedRef.current) {
      setSpeedIdx(NORMAL_SPEED_IDX);
      return;
    }
    setSpeedIdx(nextIdx);
  }, []);

  const toggleAutoSkipSegments = useCallback(() => {
    onUpdateProfileRef.current?.({ autoSkipSegments: !prefValuesRef.current.autoSkipSegments });
  }, []);

  const toggleSkipRecaps = useCallback(() => {
    onUpdateProfileRef.current?.({ skipRecaps: !prefValuesRef.current.skipRecaps });
  }, []);

  const toggleAutoNext = useCallback(() => {
    onUpdateProfileRef.current?.({ autoNext: !prefValuesRef.current.autoNext });
  }, []);

  /** Double speed while held, not in a watch party where the room sets the speed. */
  const setBoosted = useCallback((boosted: boolean) => {
    setIsBoosted(boosted && !speedLockedRef.current);
  }, []);

  return {
    isPlaying,
    setIsPlaying,
    currentTime,
    setCurrentTime,
    volume,
    setVolumeSafe,
    muted,
    setMuted,
    speedIdx,
    setSpeedIdx: setSpeedIdxSafe,
    playbackRate,
    isBoosted,
    setBoosted,
    theaterMode,
    setTheaterMode,
    isFullscreen,
    toggleFullscreen,
    autoPlay,
    autoSkipSegments,
    toggleAutoSkipSegments,
    skipRecaps,
    toggleSkipRecaps,
    autoNext,
    toggleAutoNext,
  };
}
