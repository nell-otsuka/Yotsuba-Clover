import { ReactNode, RefObject, useEffect, useRef } from 'react';
import { useDialogFocus } from '../../hooks/useDialogFocus';
import { useEscapeKey } from '../../hooks/useEscapeKey';
import { useScrollLock } from '../../hooks/useScrollLock';

interface ModalShellProps {
  mounted: boolean;
  closing: boolean;
  onClose: () => void;
  children: ReactNode;
  role?: 'dialog' | 'alertdialog';
  ariaLabel?: string;
  ariaLabelledBy?: string;
  ariaDescribedBy?: string;
  zIndexClass?: string;
  backdropClassName?: string;
  panelClassName?: string;
  initialFocusRef?: RefObject<HTMLElement | null>;
}

/**
 * Shared accessible modal container with backdrop transition, scroll lock,
 * capture-phase Escape handling, and focus trap.
 */
export function ModalShell({
  mounted,
  closing,
  onClose,
  children,
  role = 'dialog',
  ariaLabel,
  ariaLabelledBy,
  ariaDescribedBy,
  zIndexClass = 'z-[60]',
  backdropClassName = 'items-center justify-center sm:p-4',
  panelClassName = '',
  initialFocusRef,
}: ModalShellProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  useScrollLock(mounted);
  useEscapeKey(mounted && !closing, onClose);
  useDialogFocus(dialogRef, mounted && !closing);

  useEffect(() => {
    if (mounted && !closing && initialFocusRef?.current) {
      initialFocusRef.current.focus();
    }
  }, [mounted, closing, initialFocusRef]);

  if (!mounted) return null;

  return (
    <div
      onClick={onClose}
      className={`fixed inset-0 ${zIndexClass} flex overscroll-contain bg-black/75 backdrop-blur-md ${backdropClassName} ${
        closing ? 'backdrop-exit' : 'backdrop-enter'
      }`}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        role={role}
        aria-modal="true"
        aria-label={ariaLabel}
        aria-labelledby={ariaLabelledBy}
        aria-describedby={ariaDescribedBy}
        onClick={(e) => e.stopPropagation()}
        className={`outline-none ${panelClassName} ${closing ? 'modal-exit' : 'modal-enter'}`}
      >
        {children}
      </div>
    </div>
  );
}
