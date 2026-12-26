import { ReactNode, RefObject, useLayoutEffect, useRef } from 'react';
import { usePresence } from '../../hooks/usePresence';

const GAP = 6;
const EDGE = 8;

/** Below the element, or above it when there is more room. */
function placeNextTo(panel: HTMLElement, anchor: HTMLElement) {
  const box = anchor.getBoundingClientRect();
  const below = window.innerHeight - box.bottom - GAP - EDGE;
  const above = box.top - GAP - EDGE;
  const opensUp = panel.scrollHeight > below && above > below;
  Object.assign(panel.style, {
    position: 'fixed',
    margin: '0',
    left: `${box.left}px`,
    right: 'auto',
    width: `${box.width}px`,
    top: opensUp ? 'auto' : `${box.bottom + GAP}px`,
    bottom: opensUp ? `${window.innerHeight - box.top + GAP}px` : 'auto',
    maxHeight: `${opensUp ? above : below}px`,
    transformOrigin: opensUp ? 'bottom' : 'top',
  });
}

interface PopoverPanelProps {
  open: boolean;
  direction?: 'down' | 'up';
  className?: string;
  /** Lays the panel over everything next to this element, so a box that scrolls cannot cut it off. */
  floatFrom?: RefObject<HTMLElement | null>;
  children: ReactNode;
}

export function PopoverPanel({
  open,
  direction = 'down',
  className = '',
  floatFrom,
  children,
}: PopoverPanelProps) {
  const { mounted, closing } = usePresence(open, 120);
  const panelRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const panel = panelRef.current;
    const anchor = floatFrom?.current;
    if (!mounted || !panel || !anchor || !('showPopover' in panel)) return;
    const place = () => placeNextTo(panel, anchor);
    panel.popover = 'manual';
    panel.showPopover();
    place();
    window.addEventListener('scroll', place, true);
    window.addEventListener('resize', place);
    return () => {
      window.removeEventListener('scroll', place, true);
      window.removeEventListener('resize', place);
    };
  }, [mounted, floatFrom]);

  if (!mounted) return null;

  const animClass =
    direction === 'up'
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
