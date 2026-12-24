import { createPortal } from 'react-dom';
import { AlertTriangle, CheckCircle2, Info, X } from 'lucide-react';
import { useFullscreenContainer } from '../../hooks/useFullscreenContainer';
import { ToastNotice } from '../../types';

interface ToastStackProps {
  toasts: ToastNotice[];
  onDismiss: (id: number) => void;
}

export function ToastStack({ toasts, onDismiss }: ToastStackProps) {
  const portalContainer = useFullscreenContainer();

  const content = (
    <div
      aria-live="polite"
      aria-atomic="false"
      className="pointer-events-none fixed inset-x-3 top-[72px] z-[80] flex flex-col gap-2 sm:inset-x-auto sm:right-5 sm:top-20 sm:w-full sm:max-w-sm"
    >
      {toasts.map((t) => (
        <div
          key={t.id}
          role={t.tone === 'warning' ? 'alert' : 'status'}
          className={`pointer-events-auto flex items-start gap-3 rounded-xl border border-white/15 bg-[#111117] px-4 py-3 shadow-[0_18px_40px_-10px_rgba(0,0,0,0.9)] ${
            t.exiting ? 'toast-exit' : 'toast-enter'
          }`}
        >
          {t.tone === 'success' ? (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
          ) : t.tone === 'warning' ? (
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
          ) : (
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-zinc-300" />
          )}
          <div className="min-w-0 flex-1">
            <div className="text-xs font-semibold text-white">{t.title}</div>
            {t.detail && <div className="mt-0.5 text-[11px] text-zinc-400">{t.detail}</div>}
          </div>
          <button
            type="button"
            onClick={() => onDismiss(t.id)}
            className="text-zinc-500 transition-colors hover:text-zinc-200"
            aria-label="Dismiss notification"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ))}
    </div>
  );

  return portalContainer ? createPortal(content, portalContainer) : content;
}
