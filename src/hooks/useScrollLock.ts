import { useEffect } from 'react';

export interface ScrollLockRoot {
  style: {
    overflow: string;
    paddingRight?: string;
    overscrollBehavior?: string;
  };
  clientWidth?: number;
}

let locks = 0;
let previousOverflow = '';
let previousPaddingRight = '';
let previousOverscrollBehavior = '';

function measureScrollbarDelta(beforeWidth: number | null, afterWidth: number | null): number {
  if (beforeWidth === null || afterWidth === null) return 0;
  return Math.max(0, afterWidth - beforeWidth);
}

/** Stops the page from scrolling. Locks stack, so the page only scrolls again once all are released. */
export function lockScroll(root: ScrollLockRoot, computedPaddingRight?: number): () => void {
  if (locks === 0) {
    previousOverflow = root.style.overflow;
    previousPaddingRight = root.style.paddingRight ?? '';
    previousOverscrollBehavior = root.style.overscrollBehavior ?? '';

    const beforeWidth = typeof root.clientWidth === 'number' ? root.clientWidth : null;
    root.style.overflow = 'hidden';
    root.style.overscrollBehavior = 'contain';
    const afterWidth = typeof root.clientWidth === 'number' ? root.clientWidth : null;
    const scrollbarWidth = measureScrollbarDelta(beforeWidth, afterWidth);
    if (scrollbarWidth > 0) {
      const existingPadding = computedPaddingRight ?? (Number.parseFloat(previousPaddingRight) || 0);
      root.style.paddingRight = `${existingPadding + scrollbarWidth}px`;
    }
  }
  locks += 1;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    locks -= 1;
    if (locks === 0) {
      root.style.overflow = previousOverflow;
      root.style.paddingRight = previousPaddingRight;
      root.style.overscrollBehavior = previousOverscrollBehavior;
    }
  };
}

/** Keeps the page behind a modal still while the modal is shown. */
export function useScrollLock(active: boolean) {
  useEffect(() => {
    if (!active) return;
    const computedPadding =
      Number.parseFloat(window.getComputedStyle(document.documentElement).paddingRight) || 0;
    return lockScroll(document.documentElement, computedPadding);
  }, [active]);
}
