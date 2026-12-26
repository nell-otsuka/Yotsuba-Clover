import { ChevronLeft, ChevronRight } from 'lucide-react';

interface EpisodePagerProps {
  episodeCode: string;
  /** Missing at the first episode. */
  onPrevious?: () => void;
  /** Missing at the last episode. */
  onNext?: () => void;
}

const arrowClass =
  'flex h-9 w-8 items-center justify-center text-zinc-300 transition-colors hover:bg-white/10 hover:text-white disabled:pointer-events-none disabled:opacity-35';

export function EpisodePager({ episodeCode, onPrevious, onNext }: EpisodePagerProps) {
  return (
    <div className="glass-pill flex items-center overflow-hidden rounded-xl">
      <button
        type="button"
        onClick={onPrevious}
        disabled={!onPrevious}
        aria-label="Previous Episode"
        title="Previous Episode"
        className={arrowClass}
      >
        <ChevronLeft className="h-4 w-4" />
      </button>
      <span className="whitespace-nowrap px-1.5 font-mono text-[11px] font-semibold text-white [word-spacing:-0.3em]">{episodeCode}</span>
      <button
        type="button"
        onClick={onNext}
        disabled={!onNext}
        aria-label="Next Episode"
        title="Next Episode"
        className={arrowClass}
      >
        <ChevronRight className="h-4 w-4" />
      </button>
    </div>
  );
}
