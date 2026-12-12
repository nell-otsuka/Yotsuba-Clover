import { CSSProperties, ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

interface ScrollRowProps {
  label: string;
  children: ReactNode;
  className?: string;
}

const EDGE_TOLERANCE_PX = 2;

export function ScrollRow({ label, children, className = 'gap-4' }: ScrollRowProps) {
  const scrollerRef = useRef<HTMLDivElement>(null);
  const [canLeft, setCanLeft] = useState(false);
  const [canRight, setCanRight] = useState(false);

  const updateScrollState = useCallback(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const maxScroll = el.scrollWidth - el.clientWidth;
    setCanLeft(el.scrollLeft > EDGE_TOLERANCE_PX);
    setCanRight(maxScroll > EDGE_TOLERANCE_PX && el.scrollLeft < maxScroll - EDGE_TOLERANCE_PX);
  }, []);

  useEffect(() => {
    updateScrollState();
    const el = scrollerRef.current;
    if (!el) return;

    const ro = new ResizeObserver(updateScrollState);
    ro.observe(el);
    window.addEventListener('resize', updateScrollState);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', updateScrollState);
    };
  }, [updateScrollState, children]);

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

  const maskGradient =
    canLeft && canRight
      ? 'linear-gradient(to right, transparent 0%, black 48px, black calc(100% - 48px), transparent 100%)'
      : canLeft
      ? 'linear-gradient(to right, transparent 0%, black 48px, black 100%)'
      : canRight
      ? 'linear-gradient(to right, black 0%, black calc(100% - 48px), transparent 100%)'
      : undefined;

  const maskStyle: CSSProperties | undefined = maskGradient
    ? { maskImage: maskGradient, WebkitMaskImage: maskGradient }
    : undefined;

  return (
    <div className="group/scroll relative">
      <div
        ref={scrollerRef}
        role="region"
        aria-label={label}
        tabIndex={0}
        onScroll={updateScrollState}
        onKeyDown={handleKeyDown}
        style={maskStyle}
        className={`no-scrollbar flex items-start overflow-x-auto pb-2 outline-none focus-visible:ring-2 focus-visible:ring-white/25 focus-visible:rounded-xl ${className}`}
      >
        {children}
      </div>

      {canLeft && (
        <button
          type="button"
          onClick={() => scrollByDirection(-1)}
          aria-label={`Scroll ${label} left`}
          className="absolute left-1.5 top-1/2 z-10 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full border border-white/15 bg-[#0c0c12]/90 text-white shadow-xl backdrop-blur-md transition-colors hover:border-white/30 hover:bg-[#161620] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40"
        >
          <ChevronLeft className="h-4 w-4" />
        </button>
      )}

      {canRight && (
        <button
          type="button"
          onClick={() => scrollByDirection(1)}
          aria-label={`Scroll ${label} right`}
          className="absolute right-1.5 top-1/2 z-10 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full border border-white/15 bg-[#0c0c12]/90 text-white shadow-xl backdrop-blur-md transition-colors hover:border-white/30 hover:bg-[#161620] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40"
        >
          <ChevronRight className="h-4 w-4" />
        </button>
      )}
    </div>
  );
}
