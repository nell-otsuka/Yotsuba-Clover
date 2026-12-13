import { Camera } from 'lucide-react';
import { ScreenshotNote } from '../../hooks/useScreenshot';

export function ScreenshotNotePill({ note }: { note: ScreenshotNote | null }) {
  if (!note) return null;
  return (
    <div
      role="status"
      className="popover-down-enter pointer-events-none absolute right-4 top-4 z-20 flex max-w-[70%] items-center gap-2 rounded-full border border-white/15 bg-[#111117]/90 px-3.5 py-1.5 text-xs font-medium shadow-[0_14px_34px_-10px_rgba(0,0,0,0.9)] backdrop-blur-md"
    >
      <Camera className={`h-3.5 w-3.5 shrink-0 ${note.error ? 'text-amber-300' : 'text-zinc-300'}`} />
      <span className={`truncate ${note.error ? 'text-amber-100' : 'text-white'}`}>{note.text}</span>
    </div>
  );
}
