import { useEffect, useRef } from 'react';

type EscapeHandler = () => void;

interface EscapeEntry {
  callback: EscapeHandler;
}

const escapeStack: EscapeEntry[] = [];
let listenerAttached = false;

function handleWindowKeyDown(e: KeyboardEvent) {
  if (e.key !== 'Escape') return;
  const top = escapeStack[escapeStack.length - 1];
  if (!top) return;
  e.preventDefault();
  e.stopImmediatePropagation();
  top.callback();
}

function attachListener() {
  if (listenerAttached || typeof window === 'undefined') return;
  window.addEventListener('keydown', handleWindowKeyDown, { capture: true });
  listenerAttached = true;
}

function detachListenerIfEmpty() {
  if (!listenerAttached || escapeStack.length > 0 || typeof window === 'undefined') return;
  window.removeEventListener('keydown', handleWindowKeyDown, { capture: true });
  listenerAttached = false;
}

/** Returns true when at least one Escape handler is registered on the stack. */
export function hasEscapeHandlers(): boolean {
  return escapeStack.length > 0;
}

/**
 * Registers an Escape handler at the top of the LIFO stack.
 * Returns an idempotent unregister function.
 */
export function registerEscapeHandler(onClose: EscapeHandler): () => void {
  const entry: EscapeEntry = { callback: onClose };
  escapeStack.push(entry);
  attachListener();

  let removed = false;
  return () => {
    if (removed) return;
    removed = true;
    const idx = escapeStack.indexOf(entry);
    if (idx !== -1) escapeStack.splice(idx, 1);
    detachListenerIfEmpty();
  };
}

/** For menus and modals: Escape closes only the topmost active layer. */
export function useEscapeKey(enabled: boolean, onClose: () => void) {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!enabled) return;
    return registerEscapeHandler(() => onCloseRef.current());
  }, [enabled]);
}
