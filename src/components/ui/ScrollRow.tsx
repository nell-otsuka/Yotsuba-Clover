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

interface ScrollArrowButtonProps {
  direction: 'left' | 'right';
  label: string;
  visible: boolean;
  arrowOffsetClass: string;
  onClick: () => void;
}

function ScrollArrowButton({
  direction,
  label,
  visible,
  arrowOffsetClass,
  onClick,
}: ScrollArrowButtonProps) {
  const isLeft = direction === 'left';
  const Icon = isLeft ? ChevronLeft : ChevronRight;
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={`Scroll ${label} ${direction}`}
      aria-hidden={!visible}
      tabIndex={visible ? 0 : -1}
      className={`absolute ${isLeft ? 'left-1.5' : 'right-1.5'} ${arrowOffsetClass} z-10 hidden h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full border border-white/15 bg-surface-dim/90 text-white shadow-xl backdrop-blur-md transition-[opacity,background-color,border-color] duration-300 hover:border-white/30 hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40 pointer-fine:sm:flex ${visible ? 'opacity-100' : 'pointer-events-none opacity-0'}`}
    >
      <Icon className="h-4 w-4" />
    </button>
  );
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

      <ScrollArrowButton
        direction="left"
        label={label}
        visible={canLeft}
        arrowOffsetClass={arrowOffsetClass}
        onClick={() => scrollByDirection(-1)}
      />

      <ScrollArrowButton
        direction="right"
        label={label}
        visible={canRight}
        arrowOffsetClass={arrowOffsetClass}
        onClick={() => scrollByDirection(1)}
      />
    </div>
  );
}
