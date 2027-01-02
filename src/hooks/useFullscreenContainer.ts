import { useInsertionEffect, useState } from 'react';
import { getNativePlayer } from '../utils/nativePlayer';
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

/**
 * Where a window, menu or toast is drawn while it is `active`: last in the page, or in the player
 * while that is fullscreen. The element moves along as it is, so what is open keeps its state.
 */
export function usePortalHost(active: boolean): HTMLElement {
  const [host] = useState(() => {
    const element = document.createElement('div');
    element.style.display = 'contents';
    return element;
  });

  // Has to be in the page before anything inside asks for the focus
  useInsertionEffect(() => {
    if (!active) return;
    const move = () => {
      const container = resolveFullscreenContainer(document);
      if (!container || host.parentElement === container) return;
      const focused = host.contains(document.activeElement) ? document.activeElement : null;
      container.appendChild(host);
      if (focused instanceof HTMLElement) focused.focus({ preventScroll: true });
    };
    move();
    document.addEventListener('fullscreenchange', move);
    return () => {
      document.removeEventListener('fullscreenchange', move);
      host.remove();
    };
  }, [active, host]);

  return host;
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
  return Boolean(getNativePlayer()?.capabilities.pip) || Boolean(document.pictureInPictureEnabled);
}
