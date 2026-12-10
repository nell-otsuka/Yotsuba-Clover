import { Check, Loader2, X } from 'lucide-react';
import { usePresence } from '../../hooks/usePresence';

interface AniListPromptPillProps {
  visible: boolean;
  label: string;
  busy: boolean;
  onConfirm: () => void;
  onDismiss: () => void;
}

export function AniListPromptPill({
  visible,
  label,
  busy,
  onConfirm,
  onDismiss,
}: AniListPromptPillProps) {
  const { mounted, closing } = usePresence(visible, 130);
  if (!mounted) return null;

  return (
    <div
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      className={`absolute left-1/2 top-4 z-20 -translate-x-1/2 ${
        closing ? 'popover-down-exit' : 'popover-down-enter'
      }`}
    >
      <div className="flex items-center gap-2.5 rounded-full border border-white/15 bg-[#111117]/90 py-1.5 pl-3.5 pr-1.5 shadow-[0_14px_34px_-10px_rgba(0,0,0,0.9)] backdrop-blur-md">
        <span className="text-[11px] font-medium text-zinc-300">{label}</span>
        <button
          type="button"
          disabled={busy}
          onClick={onConfirm}
          className="bg-accent text-accent-fg inline-flex items-center gap-1 rounded-full px-3 py-1 text-[11px] font-semibold disabled:opacity-60"
        >
          {busy ? (
            <Loader2 className="h-3 w-3 animate-spin" />
          ) : (
            <Check className="h-3 w-3" strokeWidth={2.5} />
          )}
          Mark as Completed
        </button>
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss AniList prompt"
          className="flex h-6 w-6 items-center justify-center rounded-full text-zinc-500 transition-colors hover:bg-white/10 hover:text-zinc-200"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}
