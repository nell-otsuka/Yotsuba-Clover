import { CSSProperties, RefObject, useCallback, useEffect, useState } from 'react';
import { useDragScroll } from './useDragScroll';

const EDGE_TOLERANCE_PX = 2;

/** A row that scrolls sideways: where it can still go, and the fades and dragging that show it. */
export function useScrollEdges(ref: RefObject<HTMLElement | null>, content: unknown) {
  const [canLeft, setCanLeft] = useState(false);
  const [canRight, setCanRight] = useState(false);
  const isDragging = useDragScroll(ref);

  const update = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    const maxScroll = el.scrollWidth - el.clientWidth;
    setCanLeft(el.scrollLeft > EDGE_TOLERANCE_PX);
    setCanRight(maxScroll > EDGE_TOLERANCE_PX && el.scrollLeft < maxScroll - EDGE_TOLERANCE_PX);
  }, [ref]);

  // The content is new on most renders, but the row itself seldom is
  const [row, setRow] = useState<HTMLElement | null>(null);
  useEffect(() => {
    setRow(ref.current);
    update();
  }, [ref, update, content]);

  useEffect(() => {
    if (!row) return;
    const ro = new ResizeObserver(update);
    ro.observe(row);
    window.addEventListener('resize', update);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', update);
    };
  }, [row, update]);

  // One gradient whose edges grow and shrink, so the fades ease in and out
  const fadeStyle = {
    '--fade-left': canLeft ? '48px' : '0px',
    '--fade-right': canRight ? '48px' : '0px',
  } as CSSProperties;

  return { canLeft, canRight, isDragging, update, fadeStyle };
}
