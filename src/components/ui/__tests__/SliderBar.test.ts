import { describe, expect, it } from 'vitest';
import { nextSliderPct } from '../../../utils/slider';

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
