import type { Dispatch, MutableRefObject, SetStateAction } from 'react';
import { useEffect } from 'react';
import { hasEscapeHandlers } from './useEscapeKey';

const SPACE_HOLD_MS = 220;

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

export interface PlayerKeyboardDeps {
  isPlayingRef: MutableRefObject<boolean>;
  speedLockedRef: MutableRefObject<boolean>;
  togglePlayCbRef: MutableRefObject<(() => void) | undefined>;
  keyboardSeekRef: MutableRefObject<((sec: number) => void) | undefined>;
  durationRef: MutableRefObject<number>;
  currentTimeRef: MutableRefObject<number>;
  volumeRef: MutableRefObject<number>;
  beforeEscapeRef: MutableRefObject<(() => boolean) | undefined>;
  setIsPlaying: Dispatch<SetStateAction<boolean>>;
  setIsBoosted: Dispatch<SetStateAction<boolean>>;
  setMuted: Dispatch<SetStateAction<boolean>>;
  setTheaterMode: Dispatch<SetStateAction<boolean>>;
  setCurrentTime: Dispatch<SetStateAction<number>>;
  setVolume: Dispatch<SetStateAction<number>>;
  toggleFullscreen: () => void;
}

function createSpaceHoldController(
  deps: PlayerKeyboardDeps,
  triggerTogglePlay: () => void
) {
  let spaceDown = false;
  let spaceHeldBoost = false;
  // Space started playback on press, so letting go must not pause it again
  let playedOnPress = false;
  let holdTimer: number | null = null;

  const clear = () => {
    if (holdTimer !== null) {
      window.clearTimeout(holdTimer);
      holdTimer = null;
    }
    if (spaceHeldBoost) {
      spaceHeldBoost = false;
      deps.setIsBoosted(false);
    }
    spaceDown = false;
    playedOnPress = false;
  };

  const onDown = (e: KeyboardEvent) => {
    e.preventDefault();
    if (e.repeat) return;
    // Locked in Syncplay there is no 2x, so Space only toggles play and pause
    if (deps.speedLockedRef.current) {
      triggerTogglePlay();
      return;
    }
    // When paused, play right away; holding on still speeds up like when playing
    playedOnPress = !deps.isPlayingRef.current;
    if (playedOnPress) triggerTogglePlay();
    spaceDown = true;
    spaceHeldBoost = false;
    holdTimer = window.setTimeout(() => {
      holdTimer = null;
      if (!spaceDown || !deps.isPlayingRef.current || deps.speedLockedRef.current) return;
      spaceHeldBoost = true;
      deps.setIsBoosted(true);
    }, SPACE_HOLD_MS);
  };

  const onUp = (e: KeyboardEvent) => {
    if (e.code !== 'Space' || !spaceDown) return;
    e.preventDefault();
    if (holdTimer !== null) {
      window.clearTimeout(holdTimer);
      holdTimer = null;
    }
    const wasBoost = spaceHeldBoost;
    spaceDown = false;
    spaceHeldBoost = false;
    if (wasBoost) deps.setIsBoosted(false);
    else if (!playedOnPress) triggerTogglePlay();
    playedOnPress = false;
  };

  return { clear, onDown, onUp };
}

function seekBy(deltaSec: number, deps: PlayerKeyboardDeps) {
  const raw = deps.currentTimeRef.current + deltaSec;
  const clamped = Math.max(0, deps.durationRef.current > 0 ? Math.min(deps.durationRef.current, raw) : raw);
  deps.setCurrentTime(clamped);
  deps.keyboardSeekRef.current?.(clamped);
}

function adjustVolume(delta: number, deps: PlayerKeyboardDeps) {
  const next = Math.max(0, Math.min(100, deps.volumeRef.current + delta));
  // A held key fires again before the next render
  deps.volumeRef.current = next;
  deps.setVolume(next);
  if (delta > 0) deps.setMuted(false);
  else if (next === 0) deps.setMuted(true);
}

function handlePlaybackShortcutKey(
  e: KeyboardEvent,
  deps: PlayerKeyboardDeps,
  triggerTogglePlay: () => void
) {
  const key = e.key.toLowerCase();
  if (key === 'k') {
    e.preventDefault();
    triggerTogglePlay();
  } else if (key === 'm') {
    deps.setMuted((m) => !m);
  } else if (key === 't') {
    deps.setTheaterMode((v) => !v);
  } else if (key === 'f') {
    deps.toggleFullscreen();
  } else if (e.key === 'ArrowRight' || key === 'l') {
    seekBy(10, deps);
  } else if (e.key === 'ArrowLeft' || key === 'j') {
    seekBy(-10, deps);
  } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
    e.preventDefault();
    adjustVolume(e.key === 'ArrowUp' ? 5 : -5, deps);
  }
}

/** Binds cinema keyboard shortcuts including hold-Space for temporary 2x playback speed. */
export function usePlayerKeyboard(deps: PlayerKeyboardDeps) {
  useEffect(() => {
    const triggerTogglePlay = () => {
      if (deps.togglePlayCbRef.current) deps.togglePlayCbRef.current();
      else deps.setIsPlaying((p) => !p);
    };
    const spaceHold = createSpaceHoldController(deps, triggerTogglePlay);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (hasEscapeHandlers()) return;
        if (deps.beforeEscapeRef.current?.()) {
          e.preventDefault();
          e.stopPropagation();
          return;
        }
      }
      // Those belong to the browser, like Ctrl+F or Alt+Left
      if (shouldIgnorePlayerShortcut(e.target) || e.ctrlKey || e.altKey || e.metaKey) return;
      if (e.code === 'Space') {
        spaceHold.onDown(e);
        return;
      }
      handlePlaybackShortcutKey(e, deps, triggerTogglePlay);
    };

    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('keyup', spaceHold.onUp, true);
    window.addEventListener('blur', spaceHold.clear);
    document.addEventListener('visibilitychange', spaceHold.clear);
    return () => {
      spaceHold.clear();
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('keyup', spaceHold.onUp, true);
      window.removeEventListener('blur', spaceHold.clear);
      document.removeEventListener('visibilitychange', spaceHold.clear);
    };
  }, [deps.toggleFullscreen]);
}
