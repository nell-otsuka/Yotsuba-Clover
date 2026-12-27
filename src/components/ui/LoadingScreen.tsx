import { useLayoutEffect, useRef } from 'react';
import { Loader2 } from 'lucide-react';

/** When the spinner of `index.html` started, which is there before the app is. */
const startedAt = document.getElementById('first-spinner')?.getAnimations?.()[0]?.startTime ?? 0;

/**
 * The one spinner for the whole screen, from opening the app until a page is there. Always in the
 * same place and in step with the one before it, so a change of element cannot be seen.
 */
export function LoadingScreen({ note }: { note?: string }) {
  const spinner = useRef<SVGSVGElement>(null);
  useLayoutEffect(() => {
    const turn = spinner.current?.getAnimations?.()[0];
    if (turn) turn.startTime = startedAt;
  }, []);

  return (
    <div className="pointer-events-none fixed inset-0 flex items-center justify-center text-zinc-500">
      <Loader2 ref={spinner} className="h-6 w-6 animate-spin" aria-label="Loading" />
      {note && <p className="absolute top-1/2 mt-7 text-sm text-zinc-400">{note}</p>}
    </div>
  );
}
