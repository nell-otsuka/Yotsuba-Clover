import type { KeyboardEvent, ReactNode } from 'react';
import { useRef, useState } from 'react';
import { nextSliderPct } from '../../utils/slider';

interface HighlightRange {
  startPct: number;
  widthPct: number;
}

interface SliderBarProps {
  valuePct: number;
  bufferedPct?: number;
  highlightRanges?: HighlightRange[];
  onChangePct: (pct: number) => void;
  onCommitPct?: (pct: number) => void;
  formatTooltip?: (pct: number) => string;
  renderTooltip?: (pct: number) => ReactNode;
  tooltipHalfWidthPx?: number;
  ariaLabel: string;
  size?: 'sm' | 'md';
  className?: string;
}

interface SliderTooltipProps {
  hoverPct: number;
  leftPct: number;
  formatTooltip?: (pct: number) => string;
  renderTooltip?: (pct: number) => ReactNode;
}

function SliderTooltip({ hoverPct, leftPct, formatTooltip, renderTooltip }: SliderTooltipProps) {
  if (renderTooltip) {
    return (
      <div
        className="pointer-events-none absolute bottom-7 -translate-x-1/2"
        style={{ left: `${leftPct}%` }}
      >
        {renderTooltip(hoverPct)}
      </div>
    );
  }
  if (!formatTooltip) return null;
  return (
    <div
      className="pointer-events-none absolute -top-7 -translate-x-1/2 rounded-md border border-white/15 bg-surface-elevated px-2 py-0.5 font-mono text-[10px] font-medium text-white shadow-lg"
      style={{ left: `${leftPct}%` }}
    >
      {formatTooltip(hoverPct)}
    </div>
  );
}

function SliderHighlights({
  ranges,
  clamped,
}: {
  ranges: HighlightRange[];
  clamped: number;
}) {
  return (
    <div className="absolute inset-0 overflow-hidden rounded-full">
      {ranges.map(({ startPct, widthPct }) => (
        <div
          key={startPct}
          className="absolute inset-y-0 border-x-2 border-black/50 bg-emerald-400/45 bg-clip-padding"
          style={{ left: `${startPct}%`, width: `${widthPct}%` }}
        >
          <div
            className="h-full bg-emerald-400"
            style={{
              width: `${Math.max(0, Math.min(100, ((clamped - startPct) / widthPct) * 100))}%`,
            }}
          />
        </div>
      ))}
    </div>
  );
}

export function SliderBar({
  valuePct,
  bufferedPct,
  highlightRanges,
  onChangePct,
  onCommitPct,
  formatTooltip,
  renderTooltip,
  tooltipHalfWidthPx = 28,
  ariaLabel,
  size = 'md',
  className = 'w-full',
}: SliderBarProps) {
  const trackRef = useRef<HTMLDivElement>(null);
  const draggingRef = useRef(false);
  const lastDragPctRef = useRef<number | null>(null);
  const [hoverPct, setHoverPct] = useState<number | null>(null);

  const computePct = (clientX: number): number => {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0) return 0;
    return Math.max(0, Math.min(100, ((clientX - rect.left) / rect.width) * 100));
  };

  /** A finger leaves nothing hovering behind, unlike a mouse. */
  const endPointer = (pointerType: string, pct?: number) => {
    if (pointerType !== 'mouse') setHoverPct(null);
    if (!draggingRef.current) return;
    draggingRef.current = false;
    const finalPct = pct ?? lastDragPctRef.current;
    lastDragPctRef.current = null;
    if (finalPct !== null) onCommitPct?.(finalPct);
  };

  const clamped = Math.max(0, Math.min(100, valuePct));
  const thumbCls = size === 'sm' ? 'h-3 w-3' : 'h-3.5 w-3.5 pointer-coarse:h-4.5 pointer-coarse:w-4.5';

  const trackWidth = trackRef.current?.clientWidth || 0;
  const edgePadPct =
    trackWidth > 0 ? Math.min(48, (tooltipHalfWidthPx / trackWidth) * 100) : 0;
  const tooltipLeftPct =
    hoverPct !== null ? Math.max(edgePadPct, Math.min(100 - edgePadPct, hoverPct)) : 0;

  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const next = nextSliderPct(clamped, e.key, e.shiftKey);
    if (next === null) return;
    e.preventDefault();
    e.stopPropagation();
    onChangePct(next);
    onCommitPct?.(next);
  };

  return (
    <div
      ref={trackRef}
      role="slider"
      tabIndex={0}
      aria-label={ariaLabel}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(clamped)}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onKeyDown={handleKeyDown}
      onPointerDown={(e) => {
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        e.stopPropagation();
        draggingRef.current = true;
        const pct = computePct(e.clientX);
        lastDragPctRef.current = pct;
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          // Ignore capture errors when pointer is no longer active
        }
        onChangePct(pct);
      }}
      onPointerMove={(e) => {
        const pct = computePct(e.clientX);
        if (formatTooltip || renderTooltip) setHoverPct(pct);
        if (draggingRef.current && e.buttons === 1) {
          lastDragPctRef.current = pct;
          onChangePct(pct);
        }
      }}
      onPointerUp={(e) => {
        e.stopPropagation();
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
        endPointer(e.pointerType, computePct(e.clientX));
      }}
      onPointerCancel={(e) => endPointer(e.pointerType)}
      onLostPointerCapture={(e) => endPointer(e.pointerType)}
      onPointerLeave={() => setHoverPct(null)}
      className={`group/slider relative flex h-5 touch-none pointer-coarse:h-9 items-center select-none ${className}`}
    >
      {hoverPct !== null && (
        <SliderTooltip
          hoverPct={hoverPct}
          leftPct={tooltipLeftPct}
          formatTooltip={formatTooltip}
          renderTooltip={renderTooltip}
        />
      )}

      <div className="relative h-1 w-full rounded-full bg-white/25 transition-[height,background-color] group-hover/slider:h-1.5">
        {bufferedPct !== undefined && (
          <div
            className="absolute inset-y-0 left-0 rounded-full bg-white/30"
            style={{ width: `${Math.min(100, bufferedPct)}%` }}
          />
        )}
        <div
          className="bg-accent absolute inset-y-0 left-0 rounded-full"
          style={{ width: `${clamped}%` }}
        />
        {/* Above the watched part, and brighter there. The dark edges show it on a green accent too */}
        {highlightRanges && <SliderHighlights ranges={highlightRanges} clamped={clamped} />}
        <div
          className={`bg-accent absolute top-1/2 ${thumbCls} -translate-x-1/2 -translate-y-1/2 rounded-full shadow-md transition-transform group-hover/slider:scale-110`}
          style={{ left: `${clamped}%` }}
        />
      </div>
    </div>
  );
}
