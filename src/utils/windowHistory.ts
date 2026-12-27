/**
 * Lets Back close a window that covers the page, as on every phone. While one is open there is
 * one extra entry in the browser history, and it goes away with the last window.
 */
interface OpenWindow {
  close: () => void;
}

const windows: OpenWindow[] = [];
/** True between our own step back and the event that says it is done. */
let isStepping = false;
/** The page got another address while a window was open. */
let newAddress: string | null = null;
let waiting: (() => void)[] = [];

const readState = () => (window.history.state ?? {}) as { idx?: number; isWindow?: boolean };
export const isWindowEntry = () => Boolean(readState().isWindow);

/** Adds the extra entry when a window is open, and takes it away when none is. */
function settle(): void {
  if (isStepping) return;
  try {
    if (windows.length > 0 && !isWindowEntry()) {
      const state = { ...readState(), scrollY: window.scrollY };
      window.history.replaceState(state, '');
      window.history.pushState({ ...state, isWindow: true }, '');
    } else if (windows.length === 0 && isWindowEntry()) {
      isStepping = true;
      window.history.back();
    }
  } catch {
    // Without history (Safari limits how often it changes) windows still close by their button
    isStepping = false;
  }
}

function applyNewAddress(): void {
  if (newAddress !== null) window.history.replaceState(window.history.state, '', newAddress);
  newAddress = null;
}

export function openWindow(close: () => void): () => void {
  const entry: OpenWindow = { close };
  windows.push(entry);
  // One window can open in the same moment another one closes
  setTimeout(settle);
  return () => {
    const index = windows.indexOf(entry);
    if (index === -1) return;
    windows.splice(index, 1);
    setTimeout(settle);
  };
}

/** For every step in the history. True when it only concerned a window, not the page. */
export function closeWindowOnBack(pageIdx: number): boolean {
  if (isStepping) {
    isStepping = false;
    applyNewAddress();
    const ready = waiting;
    waiting = [];
    ready.forEach((work) => work());
    setTimeout(settle);
    return true;
  }
  if (isWindowEntry()) {
    // Forward, to a window that was closed
    settle();
    return true;
  }
  const top = windows.at(-1);
  if (!top) return false;
  const isSamePage = (readState().idx ?? 0) === pageIdx;
  if (isSamePage) applyNewAddress();
  top.close();
  setTimeout(settle);
  return isSamePage;
}

/** Remembers the address for the entry of the page, which is one below while a window is open. */
export function noteAddress(url: string): void {
  if (isWindowEntry()) newAddress = url;
}

/** Leaves the page only after the entry of a window that just closed is gone. */
export function afterWindows(work: () => void): void {
  if (!isStepping && !isWindowEntry()) work();
  else waiting.push(work);
}
