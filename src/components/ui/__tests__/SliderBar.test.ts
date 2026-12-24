import { createElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';

const hookState = vi.hoisted(() => ({
  slots: [] as unknown[],
  index: 0,
  reset() {
    this.slots = [];
    this.index = 0;
  },
}));

vi.mock('react', async () => {
  const actual = await vi.importActual<typeof import('react')>('react');
  return {
    ...actual,
    useState: (init: unknown) => {
      const idx = hookState.index++;
      if (!(idx in hookState.slots)) {
        hookState.slots[idx] = typeof init === 'function' ? (init as () => unknown)() : init;
      }
      const setState = (next: unknown) => {
        hookState.slots[idx] =
          typeof next === 'function'
            ? (next as (prev: unknown) => unknown)(hookState.slots[idx])
            : next;
      };
      return [hookState.slots[idx], setState];
    },
    useRef: (init: unknown) => {
      const idx = hookState.index++;
      if (!(idx in hookState.slots)) {
        hookState.slots[idx] = { current: init };
      }
      return hookState.slots[idx];
    },
  };
});

import { nextSliderPct } from '../../../utils/slider';
import { SliderBar } from '../SliderBar';

afterEach(() => {
  hookState.reset();
});

describe('SliderBar keyboard navigation', () => {
  it('steps by 5% on arrow keys and 1% with Shift', () => {
    expect(nextSliderPct(50, 'ArrowRight')).toBe(55);
    expect(nextSliderPct(50, 'ArrowUp')).toBe(55);
    expect(nextSliderPct(50, 'ArrowLeft')).toBe(45);
    expect(nextSliderPct(50, 'ArrowDown')).toBe(45);
    expect(nextSliderPct(50, 'ArrowRight', true)).toBe(51);
    expect(nextSliderPct(50, 'ArrowLeft', true)).toBe(49);
  });

  it('supports Home and End and clamps within 0..100', () => {
    expect(nextSliderPct(42, 'Home')).toBe(0);
    expect(nextSliderPct(42, 'End')).toBe(100);
    expect(nextSliderPct(98, 'ArrowRight')).toBe(100);
    expect(nextSliderPct(2, 'ArrowLeft')).toBe(0);
    expect(nextSliderPct(50, 'Enter')).toBeNull();
  });
});

describe('SliderBar pointer guards and classes', () => {
  it('sets touch-none on root and uses targeted transition properties', () => {
    const html = renderToStaticMarkup(
      createElement(SliderBar, { valuePct: 25, onChangePct: () => {}, ariaLabel: 'Seek' })
    );
    expect(html).toContain('touch-none');
    expect(html).toContain('transition-[height,background-color]');
    expect(html).not.toContain('transition-all');
  });

  it('ignores non-primary mouse buttons and catches setPointerCapture errors', () => {
    const onChangePct = vi.fn();
    hookState.index = 0;
    const el = SliderBar({
      valuePct: 20,
      onChangePct,
      ariaLabel: 'Seek',
    }) as ReactElement<{
      onPointerDown: (e: {
        pointerType: string;
        button: number;
        pointerId: number;
        clientX: number;
        stopPropagation: () => void;
        currentTarget: { setPointerCapture: (id: number) => void };
      }) => void;
    }>;

    // Populate trackRef with a bounding box for computePct.
    (hookState.slots[0] as { current: unknown }).current = {
      clientWidth: 100,
      getBoundingClientRect: () => ({ left: 0, width: 100 }),
    };

    const setPointerCapture = vi.fn(() => {
      throw new Error('Pointer not active');
    });
    const stopPropagation = vi.fn();

    // Right click and middle click must be ignored.
    el.props.onPointerDown({
      pointerType: 'mouse',
      button: 2,
      pointerId: 1,
      clientX: 60,
      stopPropagation,
      currentTarget: { setPointerCapture },
    });
    el.props.onPointerDown({
      pointerType: 'mouse',
      button: 1,
      pointerId: 2,
      clientX: 60,
      stopPropagation,
      currentTarget: { setPointerCapture },
    });
    expect(onChangePct).not.toHaveBeenCalled();
    expect(setPointerCapture).not.toHaveBeenCalled();
    expect(stopPropagation).not.toHaveBeenCalled();

    // Primary mouse button proceeds even when setPointerCapture throws.
    expect(() =>
      el.props.onPointerDown({
        pointerType: 'mouse',
        button: 0,
        pointerId: 3,
        clientX: 60,
        stopPropagation,
        currentTarget: { setPointerCapture },
      })
    ).not.toThrow();
    expect(stopPropagation).toHaveBeenCalledTimes(1);
    expect(setPointerCapture).toHaveBeenCalledWith(3);
    expect(onChangePct).toHaveBeenCalledWith(60);
  });
});
