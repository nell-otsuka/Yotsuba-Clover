import { RefObject, useEffect } from 'react';

const FOCUSABLE = 'button:not(:disabled), input:not(:disabled), a[href], [tabindex="0"]';

/** Moves the keyboard into an open dialog, keeps it there, and gives it back afterwards. */
export function useDialogFocus(ref: RefObject<HTMLElement | null>, open: boolean) {
  useEffect(() => {
    if (!open) return;
    const before = document.activeElement;
    ref.current?.focus();
    const onKeyDown = (e: KeyboardEvent) => {
      const dialog = ref.current;
      if (e.key !== 'Tab' || !dialog) return;
      const all = [...dialog.querySelectorAll<HTMLElement>(FOCUSABLE)];
      const edge = e.shiftKey ? all[0] : all[all.length - 1];
      const current = document.activeElement;
      if (current !== edge && current !== dialog && dialog.contains(current)) return;
      if (current === dialog && !e.shiftKey) return;
      e.preventDefault();
      (e.shiftKey ? all[all.length - 1] : all[0])?.focus();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      if (before instanceof HTMLElement) before.focus();
    };
  }, [ref, open]);
}
