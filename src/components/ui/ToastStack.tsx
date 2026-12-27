import { useRef } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, CheckCircle2, Info, X } from 'lucide-react';
import { useFullscreenContainer } from '../../hooks/useFullscreenContainer';
import { useSwipeToClose } from '../../hooks/useSwipeToClose';
import type { ToastNotice } from '../../types';

interface ToastStackProps {
  toasts: ToastNotice[];
  onDismiss: (id: number) => void;
}

function ToastCard({
  toast: t,
  onDismiss,
}: {
  toast: ToastNotice;
  onDismiss: (id: number) => void;
}) {
  const cardRef = useRef<HTMLDivElement>(null);
  useSwipeToClose(
    cardRef,
    !t.exiting,
    () => ['up', 'left', 'right'],
    () => onDismiss(t.id)
  );

  return (
    <div
      ref={cardRef}
      role={t.tone === 'warning' ? 'alert' : 'status'}
      className={`pointer-events-auto mb-2 flex min-h-14 items-center gap-3 rounded-xl border border-white/15 bg-[#111117] py-2.5 pl-4 pr-1.5 shadow-[0_18px_40px_-10px_rgba(0,0,0,0.9)] ${
        t.exiting ? 'toast-exit' : 'toast-enter'
      }`}
    >
      {t.tone === 'success' ? (
        <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
      ) : t.tone === 'warning' ? (
        <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" />
      ) : (
        <Info className="h-4 w-4 shrink-0 text-zinc-300" />
      )}
      <div className="min-w-0 flex-1">
        <div className="text-xs font-semibold text-white">{t.title}</div>
        {t.detail && <div className="mt-0.5 text-[11px] text-zinc-400">{t.detail}</div>}
      </div>
      <button
        type="button"
        onClick={() => onDismiss(t.id)}
        className="-my-2 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-zinc-400 transition-colors hover:text-white pointer-coarse:h-11 pointer-coarse:w-11"
        aria-label="Dismiss notification"
      >
        <X className="h-4 w-4 pointer-coarse:h-5 pointer-coarse:w-5" />
      </button>
    </div>
  );
}

export function ToastStack({ toasts, onDismiss }: ToastStackProps) {
  const portalContainer = useFullscreenContainer();

  const content = (
    <div
      aria-live="polite"
      aria-atomic="false"
      className="pointer-events-none fixed inset-x-3 top-[72px] z-[80] flex flex-col sm:inset-x-auto sm:right-5 sm:top-20 sm:w-full sm:max-w-sm"
    >
      {toasts.map((t) => (
        <div key={t.id} className={`toast-slot ${t.exiting ? 'is-exiting' : ''}`}>
          <div className="min-h-0">
            <ToastCard toast={t} onDismiss={onDismiss} />
          </div>
        </div>
      ))}
    </div>
  );

  return portalContainer ? createPortal(content, portalContainer) : content;
}
