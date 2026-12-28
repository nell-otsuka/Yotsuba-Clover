import { ReactNode, RefObject, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useDialogFocus } from '../../hooks/useDialogFocus';
import { useBackToClose } from '../../hooks/useBackToClose';
import { useEscapeKey } from '../../hooks/useEscapeKey';
import { usePortalHost } from '../../hooks/useFullscreenContainer';
import { useScrollLock } from '../../hooks/useScrollLock';
import { useSwipeToClose } from '../../hooks/useSwipeToClose';
import { OVERLAY_BACKDROP_CLASS } from '../ui/overlayClasses';

export type ModalVariant = 'center' | 'sheet' | 'fullscreen';

const DEFAULT_BACKDROP_BY_VARIANT: Record<ModalVariant, string> = {
  center: 'items-center justify-center p-4',
  sheet: 'items-end justify-center sm:items-center sm:p-4',
  fullscreen: 'items-center justify-center sm:p-4',
};

const SHEET_PANEL_BASE_CLASS =
  'rounded-t-2xl border-t border-white/15 bg-surface-elevated pb-[env(safe-area-inset-bottom)] shadow-2xl sm:rounded-2xl sm:border sm:pb-0';

interface ModalShellProps {
  mounted: boolean;
  closing: boolean;
  onClose: () => void;
  children: ReactNode;
  variant?: ModalVariant;
  role?: 'dialog' | 'alertdialog';
  ariaLabel?: string;
  ariaIds?: { labelledBy?: string; describedBy?: string };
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
  variant = 'center',
  role = 'dialog',
  ariaLabel,
  ariaIds,
  zIndexClass = 'z-[60]',
  backdropClassName,
  panelClassName = '',
  initialFocusRef,
}: ModalShellProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const mouseDownOnBackdropRef = useRef(false);
  const portalHost = usePortalHost(mounted);
  const isSheet = variant === 'sheet';
  useScrollLock(mounted);
  useEscapeKey(mounted && !closing, onClose);
  useBackToClose(mounted && !closing, onClose);
  useDialogFocus(dialogRef, mounted && !closing);
  useSwipeToClose(
    dialogRef,
    mounted && !closing && isSheet,
    () => (window.matchMedia('(max-width: 639px)').matches ? ['down'] : []),
    onClose
  );

  useEffect(() => {
    if (mounted && !closing && initialFocusRef?.current) {
      initialFocusRef.current.focus();
    }
  }, [mounted, closing, initialFocusRef]);

  if (!mounted) return null;

  const resolvedBackdropClassName = backdropClassName ?? DEFAULT_BACKDROP_BY_VARIANT[variant];
  const outerClassName = `fixed inset-0 ${zIndexClass} flex overscroll-contain ${OVERLAY_BACKDROP_CLASS} ${resolvedBackdropClassName} ${
    isSheet ? `modal-sheet ${closing ? 'is-closing ' : ''}` : ''
  }${closing ? 'backdrop-exit' : 'backdrop-enter'}`;
  const resolvedPanelClassName = isSheet
    ? `modal-sheet-panel ${SHEET_PANEL_BASE_CLASS} ${panelClassName}`
    : panelClassName;

  return createPortal(
    <div
      onMouseDown={(e) => {
        mouseDownOnBackdropRef.current = e.target === e.currentTarget;
      }}
      onMouseUp={(e) => {
        // The click of a press that ends inside the window still counts for what is around it
        if (e.target !== e.currentTarget) mouseDownOnBackdropRef.current = false;
      }}
      onClick={(e) => {
        const shouldClose = mouseDownOnBackdropRef.current && e.target === e.currentTarget;
        mouseDownOnBackdropRef.current = false;
        if (shouldClose) onClose();
      }}
      className={outerClassName}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        role={role}
        aria-modal="true"
        aria-label={ariaLabel}
        aria-labelledby={ariaIds?.labelledBy}
        aria-describedby={ariaIds?.describedBy}
        onClick={(e) => e.stopPropagation()}
        className={`outline-none ${resolvedPanelClassName} ${closing ? 'modal-exit' : 'modal-enter'}`}
      >
        {children}
      </div>
    </div>,
    portalHost
  );
}
