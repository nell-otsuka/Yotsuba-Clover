import { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { useEscapeKey } from '../../hooks/useEscapeKey';
import { useFullscreenContainer } from '../../hooks/useFullscreenContainer';
import { usePresence } from '../../hooks/usePresence';
import { useScrollLock } from '../../hooks/useScrollLock';

interface PlayerSheetProps {
  open: boolean;
  title: string;
  onClose: () => void;
  /** Keeps a text field at the top clear of the keyboard. */
  tall?: boolean;
  children: ReactNode;
}

/** A player menu on phones and tablets: from the bottom in portrait, from the side in landscape. */
export function PlayerSheet({ open, title, onClose, tall = false, children }: PlayerSheetProps) {
  const { mounted, closing } = usePresence(open, 180);
  const container = useFullscreenContainer();
  useScrollLock(open);
  useEscapeKey(open, onClose);
  if (!mounted || !container) return null;

  return createPortal(
    <div
      className={`player-sheet fixed inset-0 z-[70] ${closing ? 'is-closing' : ''}`}
      onClick={(e) => e.stopPropagation()}
    >
      <button
        type="button"
        aria-label="Close"
        onClick={onClose}
        className={`absolute inset-0 bg-black/60 ${closing ? 'backdrop-exit' : 'backdrop-enter'}`}
      />
      <div
        role="dialog"
        aria-label={title}
        className={`player-sheet-panel absolute inset-x-0 bottom-0 flex max-h-[78dvh] flex-col rounded-t-2xl border-t border-white/10 bg-[#0c0c12] pb-[env(safe-area-inset-bottom)] text-white shadow-2xl landscape:inset-y-0 landscape:left-auto landscape:right-0 landscape:h-full landscape:max-h-none landscape:w-[min(24rem,70vw)] landscape:rounded-none landscape:rounded-l-2xl landscape:border-l landscape:border-t-0 ${
          tall ? 'h-[78dvh]' : ''
        }`}
      >
        <div className="flex shrink-0 items-center justify-between border-b border-white/[0.06] py-1.5 pl-5 pr-2">
          <h2 className="font-display text-sm font-semibold">{title}</h2>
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
