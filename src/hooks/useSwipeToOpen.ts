import { RefObject, useEffect, useRef } from 'react';
import { flushSync } from 'react-dom';
import { swipeCompletes } from '../utils/swipe';
import { scrollsAlong, SETTLE_MS, SLOP_PX } from './useSwipeToClose';

/** Phones keep the outer edge for their own back swipe, so the start area reaches further in. */
const START_SHARE = 0.4;
/** From here the drawer wins over a banner that swipes sideways itself. */
export const DRAWER_EDGE_PX = 48;
/** Wider screens show the sidebar all the time. */
const PHONE_QUERY = '(max-width: 639px)';

/** Whether the touched element, or what is open above the page, has its own use for the swipe. */
function isTaken(from: EventTarget | null, x: number): boolean {
  return (
    !(from instanceof Element) ||
    from.closest('[data-own-swipes="all"]') !== null ||
    (x > DRAWER_EDGE_PX && from.closest('[data-own-swipes]') !== null) ||
    document.querySelector('[aria-modal="true"]') !== null ||
    scrollsAlong(from, document.documentElement, 'right')
  );
}

/**
 * Lets a finger pull a drawer in from the left side of the page. The drawer follows the finger,
 * stays when it was pulled far or fast enough, and goes back otherwise.
 */
export function useSwipeToOpen(
  panelRef: RefObject<HTMLElement | null>,
  backdropRef: RefObject<HTMLElement | null>,
  onOpen: () => void,
  onClose: () => void
) {
  const latest = useRef({ onOpen, onClose });
  latest.current = { onOpen, onClose };

  useEffect(() => {
    let start: { x: number; y: number } | null = null;
    let pulling = false;
    let distance = 0;
    let speed = 0;
    let last = { distance: 0, time: 0 };
    let settleTimer: number | undefined;

    const place = (px: number, animate: boolean) => {
      const panel = panelRef.current;
      const backdrop = backdropRef.current;
      if (!panel || !backdrop) return;
      const width = panel.offsetWidth;
      const shown = Math.min(px, width);
      // Without this, the opening animations would win over the finger
      panel.parentElement?.setAttribute('data-pulled', '');
      panel.style.transition = animate ? `transform ${SETTLE_MS}ms ease-out` : 'none';
      panel.style.transform = `translateX(${shown - width}px)`;
      backdrop.style.transition = animate ? `opacity ${SETTLE_MS}ms ease-out` : 'none';
      backdrop.style.opacity = `${shown / width}`;
    };
    const release = () => {
      for (const el of [panelRef.current, backdropRef.current]) {
        if (!el) continue;
        el.style.transition = '';
        el.style.transform = '';
        el.style.opacity = '';
      }
    };

    const onStart = (e: TouchEvent) => {
      if (e.touches.length > 1) {
        onEnd(e);
        return;
      }
      const { clientX: x, clientY: y } = e.touches[0];
      start =
        window.matchMedia(PHONE_QUERY).matches &&
        x <= window.innerWidth * START_SHARE &&
        !isTaken(e.target, x)
          ? { x, y }
          : null;
      pulling = false;
      distance = 0;
      speed = 0;
      last = { distance: 0, time: e.timeStamp };
    };

    const onMove = (e: TouchEvent) => {
      if (!start) return;
      const dx = e.touches[0].clientX - start.x;
      const dy = e.touches[0].clientY - start.y;
      if (!pulling) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) < SLOP_PX) return;
        // Something under the finger already follows it, or the page scrolls
        if (dx <= Math.abs(dy) || e.defaultPrevented || !e.cancelable) {
          start = null;
          return;
        }
        pulling = true;
        window.clearTimeout(settleTimer);
        // A quick flick can end before the next render, and the drawer has to be there by then
        flushSync(() => latest.current.onOpen());
      }
      if (e.cancelable) e.preventDefault();
      distance = Math.max(0, dx);
      const elapsed = e.timeStamp - last.time;
      if (elapsed > 0) speed = (distance - last.distance) / elapsed;
      last = { distance, time: e.timeStamp };
      place(distance, false);
    };

    const onEnd = (e: TouchEvent) => {
      const wasPulling = start !== null && pulling;
      start = null;
      pulling = false;
      if (!wasPulling) return;
      const width = panelRef.current?.offsetWidth ?? 0;
      const flick = e.timeStamp - last.time > 120 ? 0 : speed;
      const opens = e.type === 'touchend' && swipeCompletes(distance, flick, width);
      place(opens ? width : 0, true);
      if (!opens) panelRef.current?.parentElement?.setAttribute('data-pulled', 'back');
      settleTimer = window.setTimeout(() => {
        if (opens) release();
        else latest.current.onClose();
      }, SETTLE_MS);
    };

    document.addEventListener('touchstart', onStart, { passive: true });
    document.addEventListener('touchmove', onMove, { passive: false });
    document.addEventListener('touchend', onEnd);
    document.addEventListener('touchcancel', onEnd);
    return () => {
      window.clearTimeout(settleTimer);
      document.removeEventListener('touchstart', onStart);
      document.removeEventListener('touchmove', onMove);
      document.removeEventListener('touchend', onEnd);
      document.removeEventListener('touchcancel', onEnd);
    };
  }, [panelRef, backdropRef]);
}
