import { AlertTriangle } from 'lucide-react';
import type { ScreenshotNote } from '../../hooks/useScreenshot';

/** Says what happened to a screenshot, above everything else in the player. */
export function ScreenshotNotePill({ note }: { note: ScreenshotNote | null }) {
  if (!note) return null;
  return (
    <div
      role="status"
      className="pointer-events-none absolute inset-x-3 top-3 z-50 flex justify-center pointer-fine:top-8"
    >
      <div className="popover-down-enter flex min-w-0 items-center gap-3 rounded-xl border border-white/10 bg-surface-elevated p-1.5 pr-4 shadow-[0_14px_34px_-10px_rgba(0,0,0,0.9)]">
        {note.preview ? (
          <img src={note.preview} alt="" className="h-9 w-16 shrink-0 rounded-lg object-cover" />
        ) : (
          <span className="flex h-9 w-9 shrink-0 items-center justify-center">
            <AlertTriangle className="h-4 w-4 text-amber-400" />
          </span>
        )}
        <span className="truncate text-xs font-medium text-white">{note.text}</span>
      </div>
    </div>
  );
}
