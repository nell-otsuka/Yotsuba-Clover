import { ReactNode, RefObject, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useDialogFocus } from '../../hooks/useDialogFocus';
import { useBackToClose } from '../../hooks/useBackToClose';
import { useEscapeKey } from '../../hooks/useEscapeKey';
import { useFullscreenContainer } from '../../hooks/useFullscreenContainer';
import { useScrollLock } from '../../hooks/useScrollLock';
import { useSwipeToClose } from '../../hooks/useSwipeToClose';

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
 * LIFO Escape handling, focus trap, and fullscreen-aware portal rendering.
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
  const mouseDownOnBackdropRef = useRef(false);
  const portalContainer = useFullscreenContainer();
  useScrollLock(mounted);
  useEscapeKey(mounted && !closing, onClose);
  useBackToClose(mounted && !closing, onClose);
  useDialogFocus(dialogRef, mounted && !closing);
  useSwipeToClose(dialogRef, mounted && !closing, () => ['down'], onClose);

  useEffect(() => {
    if (mounted && !closing && initialFocusRef?.current) {
      initialFocusRef.current.focus();
    }
  }, [mounted, closing, initialFocusRef]);

  if (!mounted) return null;

  const content = (
    <div
      onMouseDown={(e) => {
        mouseDownOnBackdropRef.current = e.target === e.currentTarget;
      }}
      onClick={(e) => {
        const shouldClose = mouseDownOnBackdropRef.current && e.target === e.currentTarget;
        mouseDownOnBackdropRef.current = false;
        if (shouldClose) onClose();
      }}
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

  return portalContainer ? createPortal(content, portalContainer) : content;
}
