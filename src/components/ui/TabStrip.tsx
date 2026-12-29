import { ReactNode, useRef } from 'react';
import { useScrollEdges } from '../../hooks/useScrollEdges';
import { moveBetweenTabs } from '../../utils/listKeys';

interface TabStripProps {
  children: ReactNode;
  /** Accessible name for the tablist. */
  label?: string;
  /** Goes over several lines on larger screens instead of scrolling. */
  wraps?: boolean;
}

/** Tabs in one box. They fill it on phones, and scroll inside it when there are too many. */
export function TabStrip({ children, label, wraps = false }: TabStripProps) {
  const rowRef = useRef<HTMLDivElement>(null);
  const { isDragging, update, fadeStyle } = useScrollEdges(rowRef, children);
  return (
    <div className="w-full min-w-0 overflow-hidden rounded-xl border border-white/[0.08] bg-white/[0.025] p-1 sm:w-fit">
      <div
        ref={rowRef}
        role="tablist"
        aria-label={label}
        onScroll={update}
        onKeyDown={moveBetweenTabs}
        style={fadeStyle}
        className={`edge-fade no-scrollbar grid auto-cols-[minmax(max-content,1fr)] grid-flow-col overflow-x-auto sm:flex sm:items-center ${wraps ? 'sm:flex-wrap' : ''} ${isDragging ? 'cursor-grabbing select-none' : ''}`}
      >
        {children}
      </div>
    </div>
  );
}
