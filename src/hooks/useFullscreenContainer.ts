import { useEffect, useState } from 'react';
import { isTouchDevice } from './useMediaQuery';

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

/** Turns the screen on its side while the player is fullscreen. Leaving fullscreen ends it. */
export async function lockLandscape(): Promise<void> {
  // TypeScript leaves lock out because Safari does not have it
  const orientation = screen.orientation as ScreenOrientation & {
    lock?: (type: 'landscape') => Promise<void>;
  };
  await orientation?.lock?.('landscape');
}

/** Runs when a phone is turned. Tablets and computers are left alone. */
export function onPhoneTurned(run: (landscape: boolean) => void): () => void {
  const orientation = screen.orientation;
  if (!isTouchDevice() || Math.min(screen.width, screen.height) >= 600) return () => {};
  const onChange = () => run(orientation.type.startsWith('landscape'));
  orientation?.addEventListener?.('change', onChange);
  return () => orientation?.removeEventListener?.('change', onChange);
}

/** Whether the browser exposes the standard HTMLVideoElement Picture-in-Picture API. */
export function supportsPipToggle(): boolean {
  if (typeof document === 'undefined') return false;
  return Boolean(document.pictureInPictureEnabled);
}
