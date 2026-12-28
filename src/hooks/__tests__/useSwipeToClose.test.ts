import { fireEvent, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useSwipeToClose } from '../useSwipeToClose';

describe('useSwipeToClose', () => {
  let panel: HTMLElement;
  beforeEach(() => {
    vi.useFakeTimers();
    panel = document.body.appendChild(document.createElement('div'));
    Object.defineProperty(panel, 'offsetHeight', { value: 400 });
  });
  afterEach(() => {
    panel.remove();
    vi.useRealTimers();
  });

  function renderSwipe() {
    const onClose = vi.fn();
    const view = renderHook(
      ({ open }) => useSwipeToClose({ current: panel }, open, () => ['down'], onClose),
      { initialProps: { open: true } }
    );
    return { ...view, onClose };
  }
  const touch = (y: number) => ({ touches: [{ clientX: 0, clientY: y }], cancelable: true });
  const drag = (distance: number) => {
    fireEvent.touchStart(panel, touch(0));
    fireEvent.touchMove(panel, touch(10));
    fireEvent.touchMove(panel, touch(distance));
  };
  const swipe = (distance: number) => {
    drag(distance);
    fireEvent.touchEnd(panel, { touches: [], cancelable: true });
  };

  it('is back in place when opened again right after it was swiped away', () => {
    const { rerender, onClose } = renderSwipe();
    swipe(300);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(panel.style.opacity).toBe('0');
    rerender({ open: false });
    rerender({ open: true });
    expect(panel.style).toMatchObject({ opacity: '', transform: '', animation: '' });

    drag(100);
    vi.advanceTimersByTime(1000);
    expect(panel.style.transform).toBe('translateY(100px)');
  });

  it('plays its closing animation after a swipe that went back', () => {
    const { rerender } = renderSwipe();
    swipe(6);
    vi.advanceTimersByTime(1000);
    expect(panel.style.transform).toBe('');
    // Not yet, or it would play the opening animation again
    expect(panel.style.animation).toContain('none');
    rerender({ open: false });
    expect(panel.style.animation).toBe('');
  });
});
