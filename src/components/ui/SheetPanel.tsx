import { ReactNode, useRef } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, X } from 'lucide-react';
import { useBackToClose } from '../../hooks/useBackToClose';
import { useDialogFocus } from '../../hooks/useDialogFocus';
import { useEscapeKey } from '../../hooks/useEscapeKey';
import { useFullscreenContainer } from '../../hooks/useFullscreenContainer';
import { usePresence } from '../../hooks/usePresence';
import { useScrollLock } from '../../hooks/useScrollLock';
import { useSwipeToClose } from '../../hooks/useSwipeToClose';
import { CLOSE_BUTTON_CLASS } from './buttonClasses';
import { OVERLAY_BACKDROP_CLASS, OVERLAY_HEADER_CLASS, OVERLAY_TITLE_CLASS } from './overlayClasses';

interface SheetPanelProps {
  open: boolean;
  title: string;
  onClose: () => void;
  /** Always as high as it can be, for a text field at the top or a list that comes later. */
  tall?: boolean;
  /** Goes back one step, shown before the title. */
  onBack?: () => void;
  /** A button beside Close. */
  action?: ReactNode;
  /** Lighter backdrop in landscape when floating over video playback. */
  isPlayer?: boolean;
  children: ReactNode;
}

/** A menu on phones and tablets: from the bottom in portrait, a card at the side in landscape. */
export function SheetPanel({
  open,
  title,
  onClose,
  tall = false,
  onBack,
  action,
  isPlayer = false,
  children,
}: SheetPanelProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const { mounted, closing } = usePresence(open, 180);
  const container = useFullscreenContainer();
  useScrollLock(open);
  useEscapeKey(open, onClose);
  useBackToClose(open, onClose);
  useDialogFocus(panelRef, open);
  useSwipeToClose(
    panelRef,
    open,
    () => [window.matchMedia('(orientation: landscape)').matches ? 'right' : 'down'],
    onClose
  );
  if (!mounted || !container) return null;

  return createPortal(
    <div
      className={`sheet fixed inset-0 z-[70] ${closing ? 'is-closing' : ''}`}
      onClick={(e) => e.stopPropagation()}
    >
      <button
        type="button"
        aria-label="Close"
        onClick={onClose}
        className={`absolute inset-0 ${
          isPlayer
            ? `${OVERLAY_BACKDROP_CLASS} landscape:bg-black/35 landscape:backdrop-blur-[2px]`
            : OVERLAY_BACKDROP_CLASS
        } ${closing ? 'backdrop-exit' : 'backdrop-enter'}`}
      />
      <div
        ref={panelRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`sheet-panel absolute inset-x-0 bottom-0 flex max-h-[78dvh] flex-col rounded-t-2xl border-t border-white/15 bg-surface-elevated pb-[env(safe-area-inset-bottom)] text-white shadow-2xl outline-none landscape:inset-x-auto landscape:bottom-auto landscape:right-3 landscape:top-3 landscape:max-h-[calc(100dvh-1.5rem)] landscape:w-[min(21rem,42vw)] landscape:rounded-2xl landscape:border landscape:border-white/15 ${
          tall ? 'h-[78dvh] landscape:h-[calc(100dvh-1.5rem)]' : ''
        }`}
      >
        <div className={`${OVERLAY_HEADER_CLASS} pt-3 pb-3 pr-3.5${onBack ? ' pl-3.5' : ''}`}>
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              aria-label="Back"
              className={CLOSE_BUTTON_CLASS}
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
          )}
          <h2 className={OVERLAY_TITLE_CLASS}>{title}</h2>
          {action}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className={CLOSE_BUTTON_CLASS}
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-2">{children}</div>
      </div>
    </div>,
    container
  );
}
