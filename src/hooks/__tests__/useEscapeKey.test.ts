import { fireEvent, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { hasEscapeHandlers, useEscapeKey } from '../useEscapeKey';

function openLayer() {
  const onClose = vi.fn();
  const { rerender } = renderHook(({ open }) => useEscapeKey(open, onClose), {
    initialProps: { open: true },
  });
  return { onClose, close: () => rerender({ open: false }) };
}

/** Presses a key somewhere in the page. True when the page itself still gets it. */
function press(key: string): boolean {
  const onPageKey = vi.fn();
  document.body.addEventListener('keydown', onPageKey, { once: true });
  const isDefaultLeft = fireEvent.keyDown(document.body, { key });
  document.body.removeEventListener('keydown', onPageKey);
  expect(onPageKey).toHaveBeenCalledTimes(isDefaultLeft ? 1 : 0);
  return isDefaultLeft;
}

describe('useEscapeKey', () => {
  afterEach(() => vi.restoreAllMocks());

  it('closes only what was opened last, whatever is closed in between', () => {
    expect(hasEscapeHandlers()).toBe(false);
    const listen = vi.spyOn(window, 'addEventListener');
    const first = openLayer();
    const second = openLayer();
    const third = openLayer();
    expect(hasEscapeHandlers()).toBe(true);
    expect(listen.mock.calls.filter(([type]) => type === 'keydown')).toHaveLength(1);

    expect(press('Enter')).toBe(true);
    expect(third.onClose).not.toHaveBeenCalled();

    expect(press('Escape')).toBe(false);
    expect(third.onClose).toHaveBeenCalledTimes(1);

    second.close();
    press('Escape');
    expect(third.onClose).toHaveBeenCalledTimes(2);

    third.close();
    press('Escape');
    expect(first.onClose).toHaveBeenCalledTimes(1);
    expect(second.onClose).not.toHaveBeenCalled();

    first.close();
    expect(hasEscapeHandlers()).toBe(false);
    expect(press('Escape')).toBe(true);
    expect(third.onClose).toHaveBeenCalledTimes(2);
  });
});
