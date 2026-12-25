import { RefObject, useEffect, useRef } from 'react';
import { swipeCompletes } from '../utils/swipe';

export type SwipeDirection = 'down' | 'up' | 'left' | 'right';

/** Finger movement before a touch counts as a swipe or a scroll. */
export const SLOP_PX = 4;
export const SETTLE_MS = 180;
const SIGN = { down: 1, right: 1, up: -1, left: -1 } as const;

const isVertical = (dir: SwipeDirection) => dir === 'down' || dir === 'up';

/** Whether something between the finger and the panel still scrolls along with the finger. */
export function scrollsAlong(from: EventTarget | null, panel: HTMLElement, dir: SwipeDirection): boolean {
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

  useEffect(() => {
    const panel = ref.current;
    if (!active || !panel) return;

    let start: { x: number; y: number; target: EventTarget | null } | null = null;
    let dir: SwipeDirection | null = null;
    let distance = 0;
    let speed = 0;
    let last = { distance: 0, time: 0 };
    let resetTimer: number | undefined;

    const place = (px: number, animate: boolean) => {
      if (!dir) return;
      const offset = `${px * SIGN[dir]}px`;
      // The opening and closing animations would win over the finger
      panel.style.animation = 'none';
      panel.style.transition = animate ? `transform ${SETTLE_MS}ms ease-out, opacity ${SETTLE_MS}ms ease-out` : 'none';
      panel.style.transform = isVertical(dir) ? `translateY(${offset})` : `translateX(${offset})`;
    };
    const release = () => {
      panel.style.transition = '';
      panel.style.transform = '';
      panel.style.opacity = '';
    };

    const onStart = (e: TouchEvent) => {
      if (e.touches.length > 1) {
        onEnd(e);
        return;
      }
      window.clearTimeout(resetTimer);
      start = { x: e.touches[0].clientX, y: e.touches[0].clientY, target: e.target };
      dir = null;
      distance = 0;
      speed = 0;
      last = { distance: 0, time: e.timeStamp };
    };

    const onMove = (e: TouchEvent) => {
      if (!start) return;
      const dx = e.touches[0].clientX - start.x;
      const dy = e.touches[0].clientY - start.y;
      if (!dir) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) < SLOP_PX) return;
        const main: SwipeDirection =
          Math.abs(dy) > Math.abs(dx) ? (dy > 0 ? 'down' : 'up') : dx > 0 ? 'right' : 'left';
        if (
          !e.cancelable ||
          !latest.current.directions().includes(main) ||
          scrollsAlong(start.target, panel, main)
        ) {
          start = null;
          return;
        }
        dir = main;
      }
      if (e.cancelable) e.preventDefault();
      distance = Math.max(0, (isVertical(dir) ? dy : dx) * SIGN[dir]);
      const elapsed = e.timeStamp - last.time;
      if (elapsed > 0) speed = (distance - last.distance) / elapsed;
      last = { distance, time: e.timeStamp };
      place(distance, false);
    };

    const onEnd = (e: TouchEvent) => {
      if (!start || !dir) {
        start = null;
        return;
      }
      start = null;
      const size = isVertical(dir) ? panel.offsetHeight : panel.offsetWidth;
      // A finger that rested before it was lifted did not flick
      const flick = e.timeStamp - last.time > 120 ? 0 : speed;
      const closes = e.type === 'touchend' && swipeCompletes(distance, flick, size);
      place(closes ? size + 24 : 0, true);
      if (closes) {
        panel.style.opacity = '0';
        latest.current.onClose();
      }
      // Also brings the panel back when it could not be closed
      resetTimer = window.setTimeout(release, closes ? SETTLE_MS * 2 : SETTLE_MS);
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
    };
  }, [ref, active]);
}
