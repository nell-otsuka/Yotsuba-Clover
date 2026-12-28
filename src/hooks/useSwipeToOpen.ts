import type { MutableRefObject, RefObject } from 'react';
import { useEffect, useRef } from 'react';
import { flushSync } from 'react-dom';
import {
  advanceSwipeSample,
  clearSwipeStyles,
  didSwipeComplete,
  INITIAL_SWIPE_SAMPLE,
} from './swipeGestureHelpers';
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

function placeDrawer(
  panel: HTMLElement | null,
  backdrop: HTMLElement | null,
  px: number,
  animate: boolean
) {
  if (!panel || !backdrop) return;
  const width = panel.offsetWidth;
  const shown = Math.min(px, width);
  // Without this, the opening animations would win over the finger
  panel.parentElement?.setAttribute('data-pulled', '');
  panel.style.transition = animate ? `transform ${SETTLE_MS}ms ease-out` : 'none';
  panel.style.transform = `translateX(${shown - width}px)`;
  backdrop.style.transition = animate ? `opacity ${SETTLE_MS}ms ease-out` : 'none';
  backdrop.style.opacity = `${shown / width}`;
}

function attachSwipeToOpen(
  panelRef: RefObject<HTMLElement | null>,
  backdropRef: RefObject<HTMLElement | null>,
  latest: MutableRefObject<{ onOpen: () => void; onClose: () => void }>
): () => void {
  let start: { x: number; y: number } | null = null;
  let pulling = false;
  let sample = INITIAL_SWIPE_SAMPLE;
  let settleTimer: number | undefined;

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
    sample = { distance: 0, time: e.timeStamp, speed: 0 };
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
    sample = advanceSwipeSample(sample, Math.max(0, dx), e.timeStamp);
    placeDrawer(panelRef.current, backdropRef.current, sample.distance, false);
  };

  const onEnd = (e: TouchEvent) => {
    const wasPulling = start !== null && pulling;
    start = null;
    pulling = false;
    if (!wasPulling) return;
    const width = panelRef.current?.offsetWidth ?? 0;
    const opens = didSwipeComplete(e, sample, width);
    placeDrawer(panelRef.current, backdropRef.current, opens ? width : 0, true);
    if (!opens) panelRef.current?.parentElement?.setAttribute('data-pulled', 'back');
    settleTimer = window.setTimeout(() => {
      if (opens) clearSwipeStyles([panelRef.current, backdropRef.current]);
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

  useEffect(() => attachSwipeToOpen(panelRef, backdropRef, latest), [panelRef, backdropRef]);
}
