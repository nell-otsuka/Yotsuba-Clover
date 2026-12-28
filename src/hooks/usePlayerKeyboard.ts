import type { MutableRefObject } from 'react';
import { useEffect, useRef } from 'react';
import type { usePlayer } from './usePlayer';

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

interface PlayerKeyboardOptions {
  player: Pick<
    ReturnType<typeof usePlayer>,
    'isPlaying' | 'setBoosted' | 'setMuted' | 'setTheaterMode' | 'stepVolume' | 'toggleFullscreen'
  >;
  /** In a room there is no 2x. */
  speedLocked: boolean;
  onSeekBy: (deltaSec: number) => void;
  onTogglePlay: () => void;
}

/** Read when a key is pressed. Listening again on every render would drop a held Space. */
type LatestOptions = MutableRefObject<PlayerKeyboardOptions>;

function createSpaceHoldController(latest: LatestOptions) {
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
      latest.current.player.setBoosted(false);
    }
    spaceDown = false;
    playedOnPress = false;
  };

  const onDown = (e: KeyboardEvent) => {
    e.preventDefault();
    if (e.repeat) return;
    // Locked in Syncplay there is no 2x, so Space only toggles play and pause
    const { player, speedLocked, onTogglePlay } = latest.current;
    if (speedLocked) {
      onTogglePlay();
      return;
    }
    // When paused, play right away; holding on still speeds up like when playing
    playedOnPress = !player.isPlaying;
    if (playedOnPress) onTogglePlay();
    spaceDown = true;
    spaceHeldBoost = false;
    holdTimer = window.setTimeout(() => {
      holdTimer = null;
      if (!spaceDown || !latest.current.player.isPlaying || latest.current.speedLocked) return;
      spaceHeldBoost = true;
      latest.current.player.setBoosted(true);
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
    if (wasBoost) latest.current.player.setBoosted(false);
    else if (!playedOnPress) latest.current.onTogglePlay();
    playedOnPress = false;
  };

  return { clear, onDown, onUp };
}

function handlePlaybackShortcutKey(e: KeyboardEvent, options: PlayerKeyboardOptions) {
  const { player, onSeekBy, onTogglePlay } = options;
  const key = e.key.toLowerCase();
  if (key === 'k') {
    e.preventDefault();
    onTogglePlay();
  } else if (key === 'm') {
    player.setMuted((m) => !m);
  } else if (key === 't') {
    player.setTheaterMode((v) => !v);
  } else if (key === 'f') {
    player.toggleFullscreen();
  } else if (e.key === 'ArrowRight' || key === 'l') {
    onSeekBy(10);
  } else if (e.key === 'ArrowLeft' || key === 'j') {
    onSeekBy(-10);
  } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
    e.preventDefault();
    player.stepVolume(e.key === 'ArrowUp' ? 5 : -5);
  }
}

/** Binds cinema keyboard shortcuts including hold-Space for temporary 2x playback speed. */
export function usePlayerKeyboard(options: PlayerKeyboardOptions) {
  const latest = useRef(options);
  latest.current = options;

  useEffect(() => {
    const spaceHold = createSpaceHoldController(latest);
    const onKeyDown = (e: KeyboardEvent) => {
      // Those belong to the browser, like Ctrl+F or Alt+Left
      if (shouldIgnorePlayerShortcut(e.target) || e.ctrlKey || e.altKey || e.metaKey) return;
      if (e.code === 'Space') spaceHold.onDown(e);
      else handlePlaybackShortcutKey(e, latest.current);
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
  }, []);
}
