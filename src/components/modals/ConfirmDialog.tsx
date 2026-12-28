import { useRef } from 'react';
import { usePresence } from '../../hooks/usePresence';
import { Z_CLASS } from '../ui/overlayClasses';
import { ModalShell } from './ModalShell';

export interface ConfirmRequest {
  title: string;
  message: string;
  confirmLabel: string;
  /** `Cancel` when it is left out. */
  cancelLabel?: string;
  onConfirm: () => void;
}

interface ConfirmDialogProps {
  request: ConfirmRequest | null;
  onClose: () => void;
}

export function ConfirmDialog({ request, onClose }: ConfirmDialogProps) {
  const lastRequestRef = useRef(request);
  if (request) lastRequestRef.current = request;
  const cancelRef = useRef<HTMLButtonElement>(null);
  const { mounted, closing } = usePresence(Boolean(request), 140);
  const shown = request ?? lastRequestRef.current;

  if (!shown) return null;

  return (
    <ModalShell
      mounted={mounted}
      closing={closing}
      onClose={onClose}
      variant="center"
      role="alertdialog"
      ariaIds={{ labelledBy: 'confirm-title', describedBy: 'confirm-message' }}
      zIndexClass={Z_CLASS.dialog}
      panelClassName="w-full max-w-sm rounded-2xl border border-white/15 bg-surface-elevated p-5 shadow-2xl"
      initialFocusRef={cancelRef}
    >
      <h2 id="confirm-title" className="font-display text-base font-bold text-white">
        {shown.title}
      </h2>
      <p id="confirm-message" className="mt-2 text-sm leading-relaxed text-zinc-300">
        {shown.message}
      </p>
      <div className="mt-5 grid grid-cols-[minmax(0,1fr)_minmax(calc(50%-4px),max-content)] gap-2 whitespace-nowrap sm:flex sm:justify-end">
        <button
          ref={cancelRef}
          onClick={onClose}
          className="glass-pill h-10 rounded-xl px-4 text-xs font-medium text-zinc-200"
        >
          {shown.cancelLabel ?? 'Cancel'}
        </button>
        <button
          onClick={() => {
            onClose();
            shown.onConfirm();
          }}
          disabled={closing}
          className="h-10 rounded-xl border border-red-400/25 bg-red-500/15 px-4 text-xs font-semibold text-red-200 transition-colors hover:bg-red-500/30"
        >
          {shown.confirmLabel}
        </button>
      </div>
    </ModalShell>
  );
}
