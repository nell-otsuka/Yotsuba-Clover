import type { MouseEvent as ReactMouseEvent, TouchEvent as ReactTouchEvent } from 'react';
import { createContext, useCallback, useContext, useEffect, useRef } from 'react';
import {
  isEditableTarget,
  LONG_PRESS_MS,
  LONG_PRESS_SLOP_PX,
  resolveContextPoint,
} from '../../utils/contextMenu';
import type { ContextMenuPayload, OpenContextMenuArgs } from './ContextMenuHost';

export interface ContextMenuApi {
  open: (args: OpenContextMenuArgs) => void;
  close: () => void;
}

export const ContextMenuContext = createContext<ContextMenuApi | null>(null);

const TOUCH_CONTEXT_WINDOW_MS = 800;
const SUPPRESS_SAFETY_MS = 800;

let activeSuppressCleanup: (() => void) | null = null;
let lastTouchStartAt = 0;

/**
 * Swallows the synthetic click and contextmenu emitted right after a touch hold while
 * releasing immediately on the next intentional touch or pointer press.
 */
function suppressNextClick(): void {
  activeSuppressCleanup?.();
  const onClick = (event: Event) => {
    event.preventDefault();
    event.stopPropagation();
    cleanup();
  };
  const onContext = (event: Event) => {
    event.preventDefault();
  };
  const onNextPress = () => {
    cleanup();
  };
  const timer = window.setTimeout(() => cleanup(), SUPPRESS_SAFETY_MS);
  const cleanup = () => {
    window.clearTimeout(timer);
    window.removeEventListener('click', onClick, true);
    window.removeEventListener('contextmenu', onContext, true);
    window.removeEventListener('touchstart', onNextPress, true);
    window.removeEventListener('pointerdown', onNextPress, true);
    if (activeSuppressCleanup === cleanup) activeSuppressCleanup = null;
  };
  activeSuppressCleanup = cleanup;
  window.addEventListener('click', onClick, true);
  window.addEventListener('contextmenu', onContext, true);
  window.addEventListener('touchstart', onNextPress, { capture: true, passive: true });
  window.addEventListener('pointerdown', onNextPress, { capture: true, passive: true });
}

interface HoldGesture {
  x: number;
  y: number;
  target: HTMLElement | null;
  timer: number;
  fired: boolean;
  removeScroll: () => void;
}

function useHoldGesture(
  api: ContextMenuApi | null,
  openFromPayload: (mode: 'popover' | 'sheet', point: { x: number; y: number }, target: HTMLElement | null) => boolean
) {
  const holdRef = useRef<HoldGesture | null>(null);

  const clearHold = useCallback(() => {
    const hold = holdRef.current;
    if (!hold) return;
    window.clearTimeout(hold.timer);
    hold.removeScroll();
    holdRef.current = null;
  }, []);

  useEffect(() => clearHold, [clearHold]);

  const startHold = useCallback(
    (event: ReactTouchEvent<HTMLElement>) => {
      clearHold();
      if (!api || event.touches.length !== 1 || isEditableTarget(event.target)) return;
      if (event.target instanceof Element && event.target.closest('[role="menu"], [role="dialog"]')) return;
      const touch = event.touches[0];
      lastTouchStartAt = Date.now();
      const target = event.currentTarget instanceof HTMLElement ? event.currentTarget : null;
      const onScroll = () => clearHold();
      window.addEventListener('scroll', onScroll, { capture: true, passive: true });
      const removeScroll = () => window.removeEventListener('scroll', onScroll, true);
      const timer = window.setTimeout(() => {
        const current = holdRef.current;
        if (!current) return;
        current.removeScroll();
        if (!openFromPayload('sheet', { x: current.x, y: current.y }, current.target)) {
          holdRef.current = null;
          return;
        }
        current.fired = true;
        suppressNextClick();
        navigator.vibrate?.(12);
      }, LONG_PRESS_MS);
      holdRef.current = { x: touch.clientX, y: touch.clientY, target, timer, fired: false, removeScroll };
    },
    [api, clearHold, openFromPayload]
  );

  const moveHold = useCallback(
    (event: ReactTouchEvent<HTMLElement>) => {
      const hold = holdRef.current;
      if (!hold || hold.fired || event.touches.length !== 1) return;
      const touch = event.touches[0];
      if (Math.hypot(touch.clientX - hold.x, touch.clientY - hold.y) > LONG_PRESS_SLOP_PX) clearHold();
    },
    [clearHold]
  );

  const endHold = useCallback(
    (event: ReactTouchEvent<HTMLElement>) => {
      const didFire = Boolean(holdRef.current?.fired);
      clearHold();
      if (didFire && event.cancelable) event.preventDefault();
    },
    [clearHold]
  );

  return { holdRef, clearHold, startHold, moveHold, endHold };
}

/** Attaches desktop right-click and mobile long-press handlers that open the shared context menu. */
export function useContextMenuTrigger(getPayload: () => ContextMenuPayload | null) {
  const api = useContext(ContextMenuContext);
  const payloadRef = useRef(getPayload);
  payloadRef.current = getPayload;

  const openFromPayload = useCallback(
    (mode: 'popover' | 'sheet', point: { x: number; y: number }, returnFocusTo: HTMLElement | null) => {
      if (!api) return false;
      const payload = payloadRef.current();
      if (!payload || payload.actions.length === 0) return false;
      api.open({ ...payload, mode, point, returnFocusTo });
      return true;
    },
    [api]
  );

  const { holdRef, clearHold, startHold, moveHold, endHold } = useHoldGesture(api, openFromPayload);

  const onContextMenu = useCallback(
    (event: ReactMouseEvent<HTMLElement>) => {
      if (!api || event.shiftKey || isEditableTarget(event.target)) return;
      const mode: 'popover' | 'sheet' =
        Date.now() - lastTouchStartAt < TOUCH_CONTEXT_WINDOW_MS ? 'sheet' : 'popover';
      if (mode === 'sheet' && holdRef.current?.fired) {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      const point = resolveContextPoint(event);
      const focusTarget = event.currentTarget instanceof HTMLElement ? event.currentTarget : null;
      if (!openFromPayload(mode, point, focusTarget)) return;
      event.preventDefault();
      event.stopPropagation();
      if (mode === 'sheet') {
        clearHold();
        suppressNextClick();
      }
    },
    [api, clearHold, holdRef, openFromPayload]
  );

  return { onContextMenu, onTouchStart: startHold, onTouchMove: moveHold, onTouchEnd: endHold, onTouchCancel: clearHold };
}
