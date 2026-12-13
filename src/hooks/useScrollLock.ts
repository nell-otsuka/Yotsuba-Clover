import { useEffect } from 'react';

let locks = 0;
let previous = '';

/** Stops the page from scrolling. Locks stack, so the page only scrolls again once all are released. */
export function lockScroll(root: { style: { overflow: string } }): () => void {
  if (locks === 0) {
    previous = root.style.overflow;
    root.style.overflow = 'hidden';
  }
  locks += 1;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    locks -= 1;
    if (locks === 0) root.style.overflow = previous;
  };
}

/** Keeps the page behind a modal still while the modal is shown. */
export function useScrollLock(active: boolean) {
  useEffect(() => {
    if (!active) return;
    return lockScroll(document.documentElement);
  }, [active]);
}
