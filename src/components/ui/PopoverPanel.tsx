import { ReactNode, RefObject, useLayoutEffect, useRef, useState } from 'react';
import { usePresence } from '../../hooks/usePresence';

const GAP = 6;
const EDGE = 8;

/** Below the element, or above it when there is more room. */
function placeNextTo(panel: HTMLElement, anchor: HTMLElement, width?: number): boolean {
  const box = anchor.getBoundingClientRect();
  const below = window.innerHeight - box.bottom - GAP - EDGE;
  const above = box.top - GAP - EDGE;
  const opensUp = panel.scrollHeight > below && above > below;
  Object.assign(panel.style, {
    position: 'fixed',
    margin: '0',
    left: `${width ? Math.max(EDGE, box.right - width) : box.left}px`,
    right: 'auto',
    width: `${width ?? box.width}px`,
    top: opensUp ? 'auto' : `${box.bottom + GAP}px`,
    bottom: opensUp ? `${window.innerHeight - box.top + GAP}px` : 'auto',
    maxHeight: `${opensUp ? above : below}px`,
    transformOrigin: opensUp ? 'bottom' : 'top',
  });
  return opensUp;
}

interface PopoverPanelProps {
  open: boolean;
  direction?: 'down' | 'up';
  className?: string;
  /** Lays the panel over everything next to this element, so a box that scrolls cannot cut it off. */
  floatFrom?: RefObject<HTMLElement | null>;
  /** The width while it floats, ending where the element ends. As wide as the element without it. */
  floatWidth?: number;
  children: ReactNode;
}

export function PopoverPanel({
  open,
  direction = 'down',
  className = '',
  floatFrom,
  floatWidth,
  children,
}: PopoverPanelProps) {
  const { mounted, closing } = usePresence(open, 120);
  const panelRef = useRef<HTMLDivElement>(null);
  const [flippedUp, setFlippedUp] = useState(false);

  useLayoutEffect(() => {
    const panel = panelRef.current;
    const anchor = floatFrom?.current;
    if (!mounted || !panel || !anchor || !('showPopover' in panel)) {
      setFlippedUp(false);
      return;
    }
    const place = () => setFlippedUp(placeNextTo(panel, anchor, floatWidth));
    panel.popover = 'manual';
    panel.showPopover();
    place();
    window.addEventListener('scroll', place, true);
    window.addEventListener('resize', place);
    return () => {
      window.removeEventListener('scroll', place, true);
      window.removeEventListener('resize', place);
    };
  }, [mounted, floatFrom, floatWidth]);

  if (!mounted) return null;

  const effectiveDirection = direction === 'up' || flippedUp ? 'up' : 'down';
  const animClass =
    effectiveDirection === 'up'
      ? closing
        ? 'popover-up-exit'
        : 'popover-up-enter'
      : closing
      ? 'popover-down-exit'
      : 'popover-down-enter';

  return (
    <div ref={panelRef} className={`${className} ${animClass}`}>
      {children}
    </div>
  );
}
