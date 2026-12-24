import { afterEach, describe, expect, it, vi } from 'vitest';
import { hasEscapeHandlers, registerEscapeHandler } from '../useEscapeKey';

type KeyListener = (e: KeyboardEvent) => void;

function installFakeWindow() {
  const listeners: { type: string; fn: KeyListener; capture: boolean }[] = [];
  const fakeWindow = {
    addEventListener(type: string, fn: KeyListener, opts?: AddEventListenerOptions | boolean) {
      const capture = typeof opts === 'boolean' ? opts : Boolean(opts?.capture);
      listeners.push({ type, fn, capture });
    },
    removeEventListener(type: string, fn: KeyListener, opts?: EventListenerOptions | boolean) {
      const capture = typeof opts === 'boolean' ? opts : Boolean(opts?.capture);
      const idx = listeners.findIndex(
        (entry) => entry.type === type && entry.fn === fn && entry.capture === capture
      );
      if (idx !== -1) listeners.splice(idx, 1);
    },
    dispatchKey(key: string) {
      const preventDefault = vi.fn();
      const stopImmediatePropagation = vi.fn();
      const event = { key, preventDefault, stopImmediatePropagation } as unknown as KeyboardEvent;
      for (const entry of [...listeners]) {
        if (entry.type === 'keydown') {
          entry.fn(event);
        }
      }
      return { preventDefault, stopImmediatePropagation };
    },
    listenerCount() {
      return listeners.length;
    },
    hasCaptureListener() {
      return listeners.some((entry) => entry.type === 'keydown' && entry.capture);
    },
  };
  vi.stubGlobal('window', fakeWindow);
  return fakeWindow;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('useEscapeKey LIFO stack', () => {
  it('attaches a single capture listener and dispatches only the topmost handler', () => {
    const win = installFakeWindow();
    const order: string[] = [];
    expect(hasEscapeHandlers()).toBe(false);

    const offFirst = registerEscapeHandler(() => order.push('first'));
    const offSecond = registerEscapeHandler(() => order.push('second'));
    const offThird = registerEscapeHandler(() => order.push('third'));

    expect(hasEscapeHandlers()).toBe(true);
    expect(win.listenerCount()).toBe(1);
    expect(win.hasCaptureListener()).toBe(true);

    const nonEscape = win.dispatchKey('Enter');
    expect(order).toEqual([]);
    expect(nonEscape.preventDefault).not.toHaveBeenCalled();
    expect(nonEscape.stopImmediatePropagation).not.toHaveBeenCalled();

    const firstEsc = win.dispatchKey('Escape');
    expect(order).toEqual(['third']);
    expect(firstEsc.preventDefault).toHaveBeenCalledTimes(1);
    expect(firstEsc.stopImmediatePropagation).toHaveBeenCalledTimes(1);

    // Removing a middle entry keeps the topmost entry active.
    offSecond();
    win.dispatchKey('Escape');
    expect(order).toEqual(['third', 'third']);

    // Removing top falls back to the next entry underneath; unregister is idempotent.
    offThird();
    offThird();
    win.dispatchKey('Escape');
    expect(order).toEqual(['third', 'third', 'first']);
    expect(win.listenerCount()).toBe(1);

    offFirst();
    expect(hasEscapeHandlers()).toBe(false);
    expect(win.listenerCount()).toBe(0);
  });
});
