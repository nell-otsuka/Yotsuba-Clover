import { describe, expect, it } from 'vitest';
import {
  closeDialogEntry,
  createDialogStack,
  FOCUSABLE_SELECTOR,
  isVisibleFocusable,
  resolveTabTrap,
} from '../useDialogFocus';
import type { DialogFocusEntry } from '../useDialogFocus';

describe('FOCUSABLE_SELECTOR', () => {
  it('includes iframe, select, textarea, summary, and non-negative tabindex controls', () => {
    expect(FOCUSABLE_SELECTOR).toContain('iframe');
    expect(FOCUSABLE_SELECTOR).toContain('select:not(:disabled)');
    expect(FOCUSABLE_SELECTOR).toContain('textarea:not(:disabled)');
    expect(FOCUSABLE_SELECTOR).toContain('summary');
    expect(FOCUSABLE_SELECTOR).toContain('[tabindex]:not([tabindex="-1"])');
  });
});

describe('createDialogStack', () => {
  it('tracks only the topmost open dialog', () => {
    const stack = createDialogStack<object>();
    const modal = {};
    const confirm = {};
    stack.push(modal);
    expect(stack.isTop(modal)).toBe(true);
    stack.push(confirm);
    expect(stack.isTop(modal)).toBe(false);
    expect(stack.isTop(confirm)).toBe(true);
    stack.remove(confirm);
    expect(stack.isTop(modal)).toBe(true);
    stack.remove(modal);
    expect(stack.size()).toBe(0);
  });
});

describe('closeDialogEntry', () => {
  it('does not steal focus when a lower dialog closes and transfers its restore target upward', () => {
    const trigger = document.body.appendChild(document.createElement('button'));
    const lowerEl = document.body.appendChild(document.createElement('div'));
    const lowerInput = lowerEl.appendChild(document.createElement('input'));
    const upperEl = document.body.appendChild(document.createElement('div'));

    const stack = createDialogStack<DialogFocusEntry>();
    const lower: DialogFocusEntry = { element: lowerEl, restoreTo: trigger };
    const upper: DialogFocusEntry = { element: upperEl, restoreTo: lowerInput };
    stack.push(lower);
    stack.push(upper);

    // Lower dialog closes while upper is still open: must not restore focus yet
    expect(closeDialogEntry(stack, lower)).toBeNull();
    expect(upper.restoreTo).toBe(trigger);

    // Upper dialog closes next: restores focus to the original page trigger
    expect(closeDialogEntry(stack, upper)).toBe(trigger);
    expect(stack.size()).toBe(0);

    trigger.remove();
    lowerEl.remove();
    upperEl.remove();
  });

  it('falls back to the remaining top dialog if the closing dialog restore target is disconnected', () => {
    const lowerEl = document.body.appendChild(document.createElement('div'));
    const detachedButton = document.createElement('button');
    const upperEl = document.body.appendChild(document.createElement('div'));

    const stack = createDialogStack<DialogFocusEntry>();
    const lower: DialogFocusEntry = { element: lowerEl, restoreTo: null };
    const upper: DialogFocusEntry = { element: upperEl, restoreTo: detachedButton };
    stack.push(lower);
    stack.push(upper);

    expect(closeDialogEntry(stack, upper)).toBe(lowerEl);

    lowerEl.remove();
    upperEl.remove();
  });
});

describe('isVisibleFocusable', () => {
  it('filters out elements with no client rects or inside hidden/inert containers', () => {
    expect(
      isVisibleFocusable({
        getClientRects: () => ({ length: 0 }),
        closest: () => null,
      })
    ).toBe(false);

    expect(
      isVisibleFocusable({
        getClientRects: () => ({ length: 1 }),
        closest: (selector) => (selector.includes('hidden') ? {} : null),
      })
    ).toBe(false);

    expect(
      isVisibleFocusable({
        getClientRects: () => ({ length: 1 }),
        closest: () => null,
      })
    ).toBe(true);
  });
});

describe('resolveTabTrap', () => {
  const dialog = 'dialog';
  const first = 'first';
  const middle = 'middle';
  const last = 'last';

  it('keeps focus on the dialog when no focusable controls exist', () => {
    expect(
      resolveTabTrap({
        dialog,
        focusable: [],
        current: dialog,
        shiftKey: false,
        containsCurrent: true,
      })
    ).toEqual({ type: 'focus', target: dialog });

    expect(
      resolveTabTrap({
        dialog,
        focusable: [],
        current: 'outside',
        shiftKey: true,
        containsCurrent: false,
      })
    ).toEqual({ type: 'focus', target: dialog });
  });

  it('moves from dialog to first on Tab and to last on Shift+Tab', () => {
    expect(
      resolveTabTrap({
        dialog,
        focusable: [first, middle, last],
        current: dialog,
        shiftKey: false,
        containsCurrent: true,
      })
    ).toEqual({ type: 'focus', target: first });

    expect(
      resolveTabTrap({
        dialog,
        focusable: [first, middle, last],
        current: dialog,
        shiftKey: true,
        containsCurrent: true,
      })
    ).toEqual({ type: 'focus', target: last });
  });

  it('wraps focus at edges and allows normal traversal in the middle', () => {
    expect(
      resolveTabTrap({
        dialog,
        focusable: [first, middle, last],
        current: middle,
        shiftKey: false,
        containsCurrent: true,
      })
    ).toEqual({ type: 'allow' });

    expect(
      resolveTabTrap({
        dialog,
        focusable: [first, middle, last],
        current: last,
        shiftKey: false,
        containsCurrent: true,
      })
    ).toEqual({ type: 'focus', target: first });

    expect(
      resolveTabTrap({
        dialog,
        focusable: [first, middle, last],
        current: first,
        shiftKey: true,
        containsCurrent: true,
      })
    ).toEqual({ type: 'focus', target: last });
  });
});
