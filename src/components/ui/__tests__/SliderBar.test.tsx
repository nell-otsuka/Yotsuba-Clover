import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { nextSliderPct } from '../../../utils/slider';
import { SliderBar } from '../SliderBar';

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

describe('SliderBar', () => {
  it('says where it stands, and moves and saves with the keyboard', () => {
    const onChangePct = vi.fn();
    const onCommitPct = vi.fn();
    render(
      <SliderBar valuePct={25} onChangePct={onChangePct} onCommitPct={onCommitPct} ariaLabel="Seek" />
    );
    const slider = screen.getByRole('slider', { name: 'Seek' });
    expect(slider).toHaveAttribute('aria-valuenow', '25');
    fireEvent.keyDown(slider, { key: 'ArrowRight' });
    expect(onChangePct).toHaveBeenCalledExactlyOnceWith(30);
    expect(onCommitPct).toHaveBeenCalledExactlyOnceWith(30);
  });

  it('ignores non-primary mouse buttons and handles throwing setPointerCapture', () => {
    const onChangePct = vi.fn();
    const onParentPointerDownCapture = vi.fn();
    render(
      <div onPointerDownCapture={onParentPointerDownCapture}>
        <SliderBar
          valuePct={20}
          onChangePct={onChangePct}
          ariaLabel="Seek"
          formatTooltip={(pct) => `${Math.round(pct)}%`}
        />
      </div>
    );

    const slider = screen.getByRole('slider', { name: 'Seek' });
    vi.spyOn(slider, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 0,
      right: 100,
      bottom: 20,
      width: 100,
      height: 20,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });
    const setPointerCapture = vi.fn(() => {
      throw new Error('Pointer not active');
    });
    Object.defineProperty(slider, 'setPointerCapture', { value: setPointerCapture, configurable: true });
    Object.defineProperty(slider, 'hasPointerCapture', { value: () => false, configurable: true });

    // Right click and middle click must be ignored.
    fireEvent.pointerDown(slider, { pointerType: 'mouse', button: 2, pointerId: 1, clientX: 60 });
    fireEvent.pointerDown(slider, { pointerType: 'mouse', button: 1, pointerId: 2, clientX: 60 });
    expect(onChangePct).not.toHaveBeenCalled();
    expect(setPointerCapture).not.toHaveBeenCalled();

    // Primary mouse button proceeds even when setPointerCapture throws.
    fireEvent.pointerDown(slider, { pointerType: 'mouse', button: 0, pointerId: 3, clientX: 60 });
    expect(onParentPointerDownCapture).toHaveBeenCalled();
    expect(setPointerCapture).toHaveBeenCalledWith(3);
    expect(onChangePct).toHaveBeenCalledWith(60);

    fireEvent.pointerMove(slider, { pointerType: 'touch', pointerId: 4, clientX: 40, buttons: 1 });
    expect(screen.getByText('40%')).toBeInTheDocument();
  });

  it.each(['pointerUp', 'pointerCancel', 'lostPointerCapture'] as const)(
    'hides the tooltip of a finger on %s and keeps the one of a mouse',
    (end) => {
      render(
        <SliderBar valuePct={20} onChangePct={() => {}} ariaLabel="Seek" formatTooltip={() => 'Here'} />
      );
      const slider = screen.getByRole('slider', { name: 'Seek' });
      Object.defineProperty(slider, 'hasPointerCapture', { value: () => false, configurable: true });

      fireEvent.pointerMove(slider, { pointerType: 'mouse', pointerId: 1, buttons: 1 });
      fireEvent[end](slider, { pointerType: 'mouse', pointerId: 1 });
      expect(screen.getByText('Here')).toBeInTheDocument();

      fireEvent.pointerMove(slider, { pointerType: 'touch', pointerId: 2, buttons: 1 });
      fireEvent[end](slider, { pointerType: 'touch', pointerId: 2 });
      expect(screen.queryByText('Here')).not.toBeInTheDocument();
    }
  );
});
