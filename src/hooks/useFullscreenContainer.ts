import { useEffect, useState } from 'react';

interface FullscreenDocumentLike {
  fullscreenElement?: Element | null;
  body?: HTMLElement | null;
}

/** Picks the active browser fullscreen element, falling back to document.body. */
export function resolveFullscreenContainer(doc?: FullscreenDocumentLike | null): Element | null {
  if (!doc) return null;
  return doc.fullscreenElement ?? doc.body ?? null;
}

function getCurrentContainer(): Element | null {
  if (typeof document === 'undefined') return null;
  return resolveFullscreenContainer(document);
}

/**
 * Tracks the container where top-layer portals (modals, toasts) should mount so
 * they remain visible and interactive inside browser Fullscreen.
 */
export function useFullscreenContainer(): Element | null {
  const [container, setContainer] = useState<Element | null>(getCurrentContainer);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const sync = () => setContainer(resolveFullscreenContainer(document));
    sync();
    document.addEventListener('fullscreenchange', sync);
    return () => {
      document.removeEventListener('fullscreenchange', sync);
    };
  }, []);

  return container;
}
