import { ReactNode, useRef } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, X } from 'lucide-react';
import { useBackToClose } from '../../hooks/useBackToClose';
import { useEscapeKey } from '../../hooks/useEscapeKey';
import { useFullscreenContainer } from '../../hooks/useFullscreenContainer';
import { usePresence } from '../../hooks/usePresence';
import { useScrollLock } from '../../hooks/useScrollLock';
import { useSwipeToClose } from '../../hooks/useSwipeToClose';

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
  children,
}: SheetPanelProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const { mounted, closing } = usePresence(open, 180);
  const container = useFullscreenContainer();
  useScrollLock(open);
  useEscapeKey(open, onClose);
  useBackToClose(open, onClose);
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
        className={`absolute inset-0 bg-black/60 landscape:bg-black/25 ${closing ? 'backdrop-exit' : 'backdrop-enter'}`}
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-label={title}
        className={`sheet-panel absolute inset-x-0 bottom-0 flex max-h-[78dvh] flex-col rounded-t-2xl border-t border-white/10 bg-[#0c0c12] pb-[env(safe-area-inset-bottom)] text-white shadow-2xl landscape:inset-x-auto landscape:bottom-auto landscape:right-3 landscape:top-3 landscape:max-h-[calc(100dvh-1.5rem)] landscape:w-[min(21rem,42vw)] landscape:rounded-2xl landscape:border ${
          tall ? 'h-[78dvh] landscape:h-[calc(100dvh-1.5rem)]' : ''
        }`}
      >
        <div className="flex shrink-0 items-center justify-between border-b border-white/[0.06] py-1.5 pl-5 pr-2">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              aria-label="Back"
              className="-ml-3 flex h-11 w-11 items-center justify-center rounded-xl text-zinc-400 transition-colors hover:text-white"
            >
              <ChevronLeft className="h-5 w-5" />
            </button>
          )}
          <h2 className="min-w-0 flex-1 truncate font-display text-sm font-semibold">{title}</h2>
          {action}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="flex h-11 w-11 items-center justify-center rounded-xl text-zinc-400 transition-colors hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-2">{children}</div>
      </div>
    </div>,
    container
  );
}
