import type { RefObject } from 'react';
import { useEffect, useState } from 'react';

/** How far the mouse must move before a press becomes a drag instead of a click. */
const DRAG_THRESHOLD_PX = 5;

function attachDragScroll(el: HTMLElement, setIsDragging: (dragging: boolean) => void): () => void {
  let press: { x: number; scrollLeft: number; pointerId: number } | null = null;
  let dragged = false;
  let resetTimer: number | null = null;

  const clearResetTimer = () => {
    if (resetTimer !== null) {
      window.clearTimeout(resetTimer);
      resetTimer = null;
    }
  };

  const onDown = (e: PointerEvent) => {
    if (e.pointerType !== 'mouse' || e.button !== 0) return;
    clearResetTimer();
    press = { x: e.clientX, scrollLeft: el.scrollLeft, pointerId: e.pointerId };
    dragged = false;
  };
  const onMove = (e: PointerEvent) => {
    if (!press || e.pointerId !== press.pointerId) return;
    const dx = e.clientX - press.x;
    if (!dragged) {
      if (Math.abs(dx) < DRAG_THRESHOLD_PX) return;
      dragged = true;
      try {
        el.setPointerCapture(press.pointerId);
      } catch {
        // Ignore capture errors when pointer is no longer active
      }
      setIsDragging(true);
    }
    el.scrollLeft = press.scrollLeft - dx;
  };
  const onUp = (e: PointerEvent) => {
    if (!press || e.pointerId !== press.pointerId) return;
    press = null;
    setIsDragging(false);
    if (dragged) {
      clearResetTimer();
      resetTimer = window.setTimeout(() => {
        resetTimer = null;
        dragged = false;
      }, 0);
    }
  };
  // The click that ends a drag is dropped before it reaches a card
  const onClick = (e: MouseEvent) => {
    if (!dragged) return;
    clearResetTimer();
    dragged = false;
    e.preventDefault();
    e.stopPropagation();
  };
  // Stops the browser from dragging a poster image instead
  const onDragStart = (e: DragEvent) => e.preventDefault();

  el.addEventListener('pointerdown', onDown);
  el.addEventListener('pointermove', onMove);
  el.addEventListener('pointerup', onUp);
  el.addEventListener('pointercancel', onUp);
  el.addEventListener('lostpointercapture', onUp);
  el.addEventListener('click', onClick, true);
  el.addEventListener('dragstart', onDragStart);
  return () => {
    clearResetTimer();
    el.removeEventListener('pointerdown', onDown);
    el.removeEventListener('pointermove', onMove);
    el.removeEventListener('pointerup', onUp);
    el.removeEventListener('pointercancel', onUp);
    el.removeEventListener('lostpointercapture', onUp);
    el.removeEventListener('click', onClick, true);
    el.removeEventListener('dragstart', onDragStart);
  };
}

/** Lets a mouse drag scroll a row sideways. A drag never also counts as a click. */
export function useDragScroll(ref: RefObject<HTMLElement | null>): boolean {
  const [isDragging, setIsDragging] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    return attachDragScroll(el, setIsDragging);
  }, [ref]);

  return isDragging;
}
