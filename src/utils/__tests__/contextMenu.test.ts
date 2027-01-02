import { describe, expect, it } from 'vitest';
import {
  CONTEXT_MENU_EDGE,
  isEditableTarget,
  placeContextMenu,
  resolveContextPoint,
} from '../contextMenu';

describe('contextMenu utilities', () => {
  it('places the menu below and right of the pointer when there is room', () => {
    expect(
      placeContextMenu({ x: 100, y: 120 }, { width: 240, height: 180 }, { width: 1280, height: 720 })
    ).toEqual({
      left: 100,
      top: 120,
      maxHeight: 592,
      opensUp: false,
      transformOrigin: 'top left',
    });
  });

  it('flips left and upward near the bottom-right edge', () => {
    expect(
      placeContextMenu({ x: 1200, y: 690 }, { width: 240, height: 220 }, { width: 1280, height: 720 })
    ).toEqual({
      left: 960,
      top: 470,
      maxHeight: 682,
      opensUp: true,
      transformOrigin: 'bottom right',
    });
  });

  it('clamps to viewport edges and caps height on cramped screens', () => {
    expect(
      placeContextMenu({ x: 10, y: 40 }, { width: 320, height: 500 }, { width: 280, height: 240 })
    ).toEqual({
      left: CONTEXT_MENU_EDGE,
      top: 40,
      maxHeight: 192,
      opensUp: false,
      transformOrigin: 'top left',
    });
  });

  it('falls back to the element center for keyboard context menu events at (0, 0)', () => {
    const target = document.createElement('button');
    target.getBoundingClientRect = () =>
      ({ left: 100, top: 200, width: 80, height: 40, right: 180, bottom: 240, x: 100, y: 200, toJSON: () => ({}) }) as DOMRect;
    expect(resolveContextPoint({ clientX: 0, clientY: 0, currentTarget: target })).toEqual({
      x: 140,
      y: 220,
    });
    expect(resolveContextPoint({ clientX: 55, clientY: 75, currentTarget: target })).toEqual({
      x: 55,
      y: 75,
    });
  });

  it('identifies editable controls and ignores normal card buttons', () => {
    const input = document.createElement('input');
    const wrapper = document.createElement('div');
    wrapper.contentEditable = 'true';
    const editableChild = document.createElement('span');
    wrapper.appendChild(editableChild);
    const button = document.createElement('button');

    expect(isEditableTarget(input)).toBe(true);
    expect(isEditableTarget(editableChild)).toBe(true);
    expect(isEditableTarget(button)).toBe(false);
    expect(isEditableTarget(null)).toBe(false);
  });
});
