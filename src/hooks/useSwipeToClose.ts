import type { MutableRefObject, RefObject } from 'react';
import { useEffect, useRef } from 'react';
import {
  advanceSwipeSample,
  clearSwipeStyles,
  didSwipeComplete,
  INITIAL_SWIPE_SAMPLE,
} from './swipeGestureHelpers';

export type SwipeDirection = 'down' | 'up' | 'left' | 'right';

/** Finger movement before a touch counts as a swipe or a scroll. */
export const SLOP_PX = 4;
export const SETTLE_MS = 180;
const SIGN = { down: 1, right: 1, up: -1, left: -1 } as const;

const isVertical = (dir: SwipeDirection) => dir === 'down' || dir === 'up';

/** Whether something between the finger and the panel still scrolls along with the finger. */
export function scrollsAlong(
  from: EventTarget | null,
  panel: HTMLElement,
  dir: SwipeDirection
): boolean {
  for (let el = from as HTMLElement | null; el; el = el.parentElement) {
    if (el.matches('[role="slider"], input[type="range"]')) return true;
    const style = getComputedStyle(el);
    const vertical = isVertical(dir);
    if (/auto|scroll/.test(vertical ? style.overflowY : style.overflowX)) {
      const at = vertical ? el.scrollTop : el.scrollLeft;
      const end = vertical ? el.scrollHeight - el.clientHeight : el.scrollWidth - el.clientWidth;
      if (SIGN[dir] === 1 ? at > 1 : at < end - 1) return true;
    }
    if (el === panel) return false;
  }
  return false;
}

function resolveSwipeDirection(dx: number, dy: number): SwipeDirection {
  if (Math.abs(dy) > Math.abs(dx)) return dy > 0 ? 'down' : 'up';
  return dx > 0 ? 'right' : 'left';
}

function placePanel(panel: HTMLElement, dir: SwipeDirection, px: number, animate: boolean) {
  const offset = `${px * SIGN[dir]}px`;
  // The opening and closing animations would win over the finger
  panel.style.animation = 'none';
  panel.style.transition = animate
    ? `transform ${SETTLE_MS}ms ease-out, opacity ${SETTLE_MS}ms ease-out`
    : 'none';
  panel.style.transform = isVertical(dir) ? `translateY(${offset})` : `translateX(${offset})`;
}

function createStyleReset(panel: HTMLElement, timerRef: MutableRefObject<number | null>) {
  const stopReset = () => {
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = null;
  };
  const scheduleReset = (delay: number) => {
    stopReset();
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      clearSwipeStyles([panel]);
    }, delay);
  };
  // Opened again while it was still on its way out
  if (timerRef.current !== null) {
    stopReset();
    clearSwipeStyles([panel]);
    panel.style.animation = '';
  }
  return { stopReset, scheduleReset };
}

function attachSwipeToClose(
  panel: HTMLElement,
  latest: MutableRefObject<{ directions: () => SwipeDirection[]; onClose: () => void }>,
  resetTimerRef: MutableRefObject<number | null>
): () => void {
  let start: { x: number; y: number; target: EventTarget | null } | null = null;
  let dir: SwipeDirection | null = null;
  let sample = INITIAL_SWIPE_SAMPLE;
  const { stopReset, scheduleReset } = createStyleReset(panel, resetTimerRef);

  const onStart = (e: TouchEvent) => {
    if (e.touches.length > 1) {
      onEnd(e);
      return;
    }
    stopReset();
    start = { x: e.touches[0].clientX, y: e.touches[0].clientY, target: e.target };
    dir = null;
    sample = { distance: 0, time: e.timeStamp, speed: 0 };
  };

  const lockDirection = (e: TouchEvent, dx: number, dy: number): boolean => {
    if (!start || Math.max(Math.abs(dx), Math.abs(dy)) < SLOP_PX) return false;
    const main = resolveSwipeDirection(dx, dy);
    if (
      !e.cancelable ||
      !latest.current.directions().includes(main) ||
      scrollsAlong(start.target, panel, main)
    ) {
      start = null;
      return false;
    }
    dir = main;
    return true;
  };

  const onMove = (e: TouchEvent) => {
    if (!start) return;
    const dx = e.touches[0].clientX - start.x;
    const dy = e.touches[0].clientY - start.y;
    if (!dir && !lockDirection(e, dx, dy)) return;
    if (!dir) return;
    if (e.cancelable) e.preventDefault();
    const distance = Math.max(0, (isVertical(dir) ? dy : dx) * SIGN[dir]);
    sample = advanceSwipeSample(sample, distance, e.timeStamp);
    placePanel(panel, dir, distance, false);
  };

  const onEnd = (e: TouchEvent) => {
    if (!start || !dir) {
      start = null;
      return;
    }
    start = null;
    const size = isVertical(dir) ? panel.offsetHeight : panel.offsetWidth;
    const closes = didSwipeComplete(e, sample, size);
    placePanel(panel, dir, closes ? size + 24 : 0, true);
    if (closes) {
      panel.style.opacity = '0';
      latest.current.onClose();
    }
    // Also brings the panel back when it could not be closed
    scheduleReset(closes ? SETTLE_MS * 2 : SETTLE_MS);
  };

  panel.addEventListener('touchstart', onStart, { passive: true });
  panel.addEventListener('touchmove', onMove, { passive: false });
  panel.addEventListener('touchend', onEnd);
  panel.addEventListener('touchcancel', onEnd);
  return () => {
    panel.removeEventListener('touchstart', onStart);
    panel.removeEventListener('touchmove', onMove);
    panel.removeEventListener('touchend', onEnd);
    panel.removeEventListener('touchcancel', onEnd);
    // Closed another way after a swipe that went back, so its closing animation plays again
    if (resetTimerRef.current === null) panel.style.animation = '';
  };
}

/**
 * Lets a finger drag a panel out of the screen the way it came in. The panel follows the finger,
 * closes when it was moved far or fast enough, and goes back otherwise. Scrolling comes first.
 */
export function useSwipeToClose(
  ref: RefObject<HTMLElement | null>,
  active: boolean,
  directions: () => SwipeDirection[],
  onClose: () => void
) {
  const latest = useRef({ directions, onClose });
  latest.current = { directions, onClose };
  const resetTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const panel = ref.current;
    if (!active || !panel) return;
    return attachSwipeToClose(panel, latest, resetTimerRef);
  }, [ref, active]);
}
