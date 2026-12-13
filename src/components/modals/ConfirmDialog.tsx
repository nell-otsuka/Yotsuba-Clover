import { useEffect, useRef } from 'react';
import { usePresence } from '../../hooks/usePresence';
import { useScrollLock } from '../../hooks/useScrollLock';

export interface ConfirmRequest {
  title: string;
  message: string;
  confirmLabel: string;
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
  useScrollLock(mounted);

  useEffect(() => {
    if (request) cancelRef.current?.focus();
  }, [request]);

  if (!mounted || !shown) return null;

  return (
    <div
      onClick={onClose}
      className={`fixed inset-0 z-[70] flex items-center justify-center bg-black/75 p-4 backdrop-blur-md ${
        closing ? 'backdrop-exit' : 'backdrop-enter'
      }`}
    >
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="confirm-title"
        aria-describedby="confirm-message"
        onClick={(e) => e.stopPropagation()}
        className={`w-full max-w-sm rounded-2xl border border-white/15 bg-[#111117] p-5 shadow-2xl ${
          closing ? 'modal-exit' : 'modal-enter'
        }`}
      >
        <h2 id="confirm-title" className="font-display text-base font-bold text-white">
          {shown.title}
        </h2>
        <p id="confirm-message" className="mt-2 text-sm leading-relaxed text-zinc-300">
          {shown.message}
        </p>
        <div className="mt-5 flex justify-end gap-2">
          <button
            ref={cancelRef}
            onClick={onClose}
            className="glass-pill h-10 rounded-xl px-4 text-xs font-medium text-zinc-200"
          >
            Keep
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
      </div>
    </div>
  );
}
