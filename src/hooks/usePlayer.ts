import { RefObject, useCallback, useEffect, useRef, useState } from 'react';
import { MediaItem, UserAccount } from '../types';
import {
  clampVolume,
  loadPlayerVolume,
  resolvePlaybackRate,
  savePlayerVolume,
} from '../utils/playerVolume';
import { loadAutoSkipSegments, saveAutoSkipSegments } from '../utils/skipSegments';
import {
  isTauriFullscreen,
  isTauriRuntime,
  setTauriFullscreen,
  toggleTauriFullscreen,
} from '../utils/tauriDesktop';

export const SUB_TRACKS = ['EN ASS (Styled)', 'EN SRT', 'Off'];
export const AUDIO_TRACKS = ['Japanese · Original', 'English'];
export const PLAYBACK_SPEEDS = [0.75, 1, 1.25, 1.5, 2];
const NORMAL_SPEED_IDX = 1;
const SPACE_HOLD_MS = 220;

interface UsePlayerOptions {
  item: MediaItem;
  currentUser: UserAccount;
  durationSec: number;
  initialTimeSec: number;
  isLiveVideo: boolean;
  /** The watch party's speed while in one; it locks the speed controls. */
  syncRate?: number | null;
  playerRef: RefObject<HTMLDivElement | null>;
  onKeyboardSeek?: (sec: number) => void;
  onKeyboardTogglePlay?: () => void;
  onBeforeEscape?: () => boolean;
}

function isEditableTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el) return false;
  const tag = el.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
}

export function usePlayer({
  item,
  currentUser,
  durationSec,
  initialTimeSec,
  isLiveVideo,
  syncRate = null,
  playerRef,
  onKeyboardSeek,
  onKeyboardTogglePlay,
  onBeforeEscape,
}: UsePlayerOptions) {
  const defaultSub =
    currentUser.preferredSubs === 'off'
      ? SUB_TRACKS[2]
      : item.category === 'anime'
      ? SUB_TRACKS[0]
      : SUB_TRACKS[1];

  const defaultAudio = item.category === 'anime' ? AUDIO_TRACKS[0] : AUDIO_TRACKS[1];

  const [isPlaying, setIsPlaying] = useState(currentUser.autoPlay);
  const [currentTime, setCurrentTime] = useState(initialTimeSec);
  const currentTimeRef = useRef(currentTime);
  currentTimeRef.current = currentTime;
  const [initialVol] = useState(() => loadPlayerVolume());
  const [volume, setVolume] = useState(initialVol.volume);
  const [muted, setMuted] = useState(initialVol.muted);
  const [subTrack, setSubTrack] = useState(defaultSub);
  const [audioTrack, setAudioTrack] = useState(defaultAudio);
  const [speedIdx, setSpeedIdx] = useState(NORMAL_SPEED_IDX);
  const [isBoosted, setIsBoosted] = useState(false);
  const [theaterMode, setTheaterMode] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [autoPlay, setAutoPlay] = useState(currentUser.autoPlay);
  const [autoSkipSegments, setAutoSkipSegments] = useState(() =>
    loadAutoSkipSegments(currentUser.autoSkipSegments)
  );
  const [autoNext, setAutoNext] = useState(currentUser.autoNext);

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

  // Persist volume & muted state across episodes, titles, and reloads
  useEffect(() => {
    savePlayerVolume({ volume, muted });
  }, [volume, muted]);

  // Persist auto-skip preference in browser storage instead of tying it to the account
  useEffect(() => {
    saveAutoSkipSegments(autoSkipSegments);
  }, [autoSkipSegments]);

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

  useEffect(() => {
    setCurrentTime(initialTimeSec);
    setIsPlaying(currentUser.autoPlay);
    setSubTrack(defaultSub);
    setAudioTrack(defaultAudio);
    setAutoPlay(currentUser.autoPlay);
    setAutoNext(currentUser.autoNext);
  }, [
    item.id,
    currentUser.id,
    initialTimeSec,
    defaultSub,
    defaultAudio,
    currentUser.autoPlay,
    currentUser.autoNext,
  ]);

  const playbackRate = resolvePlaybackRate({
    selectedRate: PLAYBACK_SPEEDS[speedIdx] ?? 1,
    isBoosted,
    syncRate,
  });

  // Fallback preview ticker only when no live <video> is attached
  useEffect(() => {
    if (isLiveVideo || !isPlaying) return;
    const id = setInterval(() => {
      setCurrentTime((t) => {
        if (t + playbackRate >= durationSec) {
          setIsPlaying(false);
          return durationSec;
        }
        return t + playbackRate;
      });
    }, 1000);
    return () => clearInterval(id);
  }, [isLiveVideo, isPlaying, playbackRate, durationSec]);

  const toggleFullscreen = useCallback(() => {
    if (isTauriRuntime()) {
      void toggleTauriFullscreen()
        .then((nextFs) => setIsFullscreen(nextFs))
        .catch(() => {});
      return;
    }
    if (!document.fullscreenElement) {
      playerRef.current?.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  }, [playerRef]);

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
      if (e.key === 'Escape' && beforeEscapeRef.current?.()) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      if (isEditableTarget(e.target)) return;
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
      } else if (e.key === 'Escape' && isFullscreen && isTauriRuntime()) {
        e.preventDefault();
        e.stopPropagation();
        toggleFullscreen();
      } else if (e.key === 'ArrowRight' || e.key.toLowerCase() === 'l') {
        const next = Math.min(durationRef.current, currentTimeRef.current + 10);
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
  }, [isFullscreen, toggleFullscreen]);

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

  return {
    isPlaying,
    setIsPlaying,
    currentTime,
    setCurrentTime,
    volume,
    setVolumeSafe,
    muted,
    setMuted,
    subTrack,
    setSubTrack,
    audioTrack,
    setAudioTrack,
    speedIdx,
    setSpeedIdx: setSpeedIdxSafe,
    playbackRate,
    isBoosted,
    theaterMode,
    setTheaterMode,
    isFullscreen,
    toggleFullscreen,
    autoPlay,
    setAutoPlay,
    autoSkipSegments,
    setAutoSkipSegments,
    autoNext,
    setAutoNext,
  };
}
