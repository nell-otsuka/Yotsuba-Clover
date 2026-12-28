import { RefObject, useEffect } from 'react';

export const FOCUSABLE_SELECTOR = [
  'button:not(:disabled)',
  'input:not(:disabled)',
  'select:not(:disabled)',
  'textarea:not(:disabled)',
  'a[href]',
  'iframe',
  'summary',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

export interface DialogStack<T> {
  push: (entry: T) => void;
  remove: (entry: T) => void;
  isTop: (entry: T) => boolean;
  size: () => number;
}

export function createDialogStack<T>(): DialogStack<T> {
  const stack: T[] = [];
  return {
    push(entry: T) {
      const idx = stack.indexOf(entry);
      if (idx !== -1) stack.splice(idx, 1);
      stack.push(entry);
    },
    remove(entry: T) {
      const idx = stack.indexOf(entry);
      if (idx !== -1) stack.splice(idx, 1);
    },
    isTop(entry: T): boolean {
      return stack.length > 0 && stack[stack.length - 1] === entry;
    },
    size(): number {
      return stack.length;
    },
  };
}

export interface FocusableCandidate {
  getClientRects: () => { length: number };
  closest: (selector: string) => unknown;
}

export function isVisibleFocusable(el: FocusableCandidate): boolean {
  if (el.getClientRects().length === 0) return false;
  if (el.closest('[hidden],[inert]')) return false;
  return true;
}

export type TabTrapAction<T> = { type: 'allow' } | { type: 'focus'; target: T };

/** Determines whether Tab should be intercepted inside the topmost dialog. */
export function resolveTabTrap<T>(opts: {
  dialog: T;
  focusable: T[];
  current: T | null;
  shiftKey: boolean;
  containsCurrent: boolean;
}): TabTrapAction<T> {
  const { dialog, focusable, current, shiftKey, containsCurrent } = opts;
  if (focusable.length === 0) {
    return { type: 'focus', target: dialog };
  }
  const first = focusable[0];
  const last = focusable[focusable.length - 1];
  const edge = shiftKey ? first : last;
  if (current !== edge && current !== dialog && containsCurrent) {
    return { type: 'allow' };
  }
  if (current === dialog && !shiftKey) {
    return { type: 'focus', target: first };
  }
  return { type: 'focus', target: shiftKey ? last : first };
}

const dialogStack = createDialogStack<object>();

/** Moves the keyboard into an open dialog, keeps it there, and gives it back afterwards. */
export function useDialogFocus(ref: RefObject<HTMLElement | null>, open: boolean) {
  useEffect(() => {
    if (!open) return;
    const token = {};
    dialogStack.push(token);
    const before = document.activeElement;
    ref.current?.focus();
    const onKeyDown = (e: KeyboardEvent) => {
      const dialog = ref.current;
      if (e.key !== 'Tab' || !dialog || !dialogStack.isTop(token)) return;
      const all = Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
        isVisibleFocusable
      );
      const current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      const action = resolveTabTrap({
        dialog,
        focusable: all,
        current,
        shiftKey: e.shiftKey,
        containsCurrent: current !== null && dialog.contains(current),
      });
      if (action.type === 'allow') return;
      e.preventDefault();
      action.target.focus();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      dialogStack.remove(token);
      if (before instanceof HTMLElement && before.isConnected) before.focus();
    };
  }, [ref, open]);
}
