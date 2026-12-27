import { ReactNode, useRef } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useScrollEdges } from '../../hooks/useScrollEdges';

interface ScrollRowProps {
  label: string;
  children: ReactNode;
  className?: string;
  /** Vertical anchor class for scroll arrows so they align with the media cover/avatar center. */
  arrowOffsetClass?: string;
}

export function ScrollRow({
  label,
  children,
  className = 'gap-4',
  arrowOffsetClass = 'top-1/2',
}: ScrollRowProps) {
  const scrollerRef = useRef<HTMLDivElement>(null);
  const { canLeft, canRight, isDragging, update, fadeStyle } = useScrollEdges(
    scrollerRef,
    children
  );

  const scrollByDirection = (dir: -1 | 1) => {
    const el = scrollerRef.current;
    if (!el) return;
    const step = Math.max(220, Math.round(el.clientWidth * 0.75));
    el.scrollBy({ left: dir * step, behavior: 'smooth' });
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'ArrowRight' && canRight) {
      e.preventDefault();
      scrollByDirection(1);
    } else if (e.key === 'ArrowLeft' && canLeft) {
      e.preventDefault();
      scrollByDirection(-1);
    }
  };

  return (
    <div className="group/scroll relative flow-root">
      <div
        ref={scrollerRef}
        role="region"
        aria-label={label}
        tabIndex={0}
        onScroll={update}
        onKeyDown={handleKeyDown}
        style={fadeStyle}
        className={`scroll-row-fade no-scrollbar -mx-3.5 -mt-1 px-3.5 pt-1 pointer-coarse:sm:-mx-7 pointer-coarse:sm:px-7 pointer-fine:sm:-mx-1 pointer-fine:sm:px-1 flex items-start overflow-x-auto pb-2 outline-none focus-visible:ring-2 focus-visible:ring-white/25 focus-visible:rounded-xl ${isDragging ? 'cursor-grabbing select-none' : ''} ${className}`}
      >
        {children}
      </div>

      <button
        type="button"
        onClick={() => scrollByDirection(-1)}
        aria-label={`Scroll ${label} left`}
        aria-hidden={!canLeft}
        tabIndex={canLeft ? 0 : -1}
        className={`absolute left-1.5 ${arrowOffsetClass} z-10 hidden h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full border border-white/15 bg-surface-dim/90 text-white shadow-xl backdrop-blur-md transition-[opacity,background-color,border-color] duration-300 hover:border-white/30 hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40 pointer-fine:sm:flex ${canLeft ? 'opacity-100' : 'pointer-events-none opacity-0'}`}
      >
        <ChevronLeft className="h-4 w-4" />
      </button>

      <button
        type="button"
        onClick={() => scrollByDirection(1)}
        aria-label={`Scroll ${label} right`}
        aria-hidden={!canRight}
        tabIndex={canRight ? 0 : -1}
        className={`absolute right-1.5 ${arrowOffsetClass} z-10 hidden h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full border border-white/15 bg-surface-dim/90 text-white shadow-xl backdrop-blur-md transition-[opacity,background-color,border-color] duration-300 hover:border-white/30 hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40 pointer-fine:sm:flex ${canRight ? 'opacity-100' : 'pointer-events-none opacity-0'}`}
      >
        <ChevronRight className="h-4 w-4" />
      </button>
    </div>
  );
}
