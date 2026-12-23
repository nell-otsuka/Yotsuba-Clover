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

function measureScrollbarWidth(root: ScrollLockRoot, viewportWidth?: number): number {
  if (typeof viewportWidth !== 'number' || typeof root.clientWidth !== 'number') return 0;
  return Math.max(0, viewportWidth - root.clientWidth);
}

/** Stops the page from scrolling. Locks stack, so the page only scrolls again once all are released. */
export function lockScroll(
  root: ScrollLockRoot,
  viewportWidth?: number,
  computedPaddingRight?: number
): () => void {
  if (locks === 0) {
    previousOverflow = root.style.overflow;
    previousPaddingRight = root.style.paddingRight ?? '';
    previousOverscrollBehavior = root.style.overscrollBehavior ?? '';

    const scrollbarWidth = measureScrollbarWidth(root, viewportWidth);
    root.style.overflow = 'hidden';
    root.style.overscrollBehavior = 'contain';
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
    return lockScroll(document.documentElement, window.innerWidth, computedPadding);
  }, [active]);
}
