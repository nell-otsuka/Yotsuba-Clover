import { ReactNode } from 'react';
import { usePresence } from '../../hooks/usePresence';

interface PopoverPanelProps {
  open: boolean;
  direction?: 'down' | 'up';
  className?: string;
  children: ReactNode;
}

export function PopoverPanel({
  open,
  direction = 'down',
  className = '',
  children,
}: PopoverPanelProps) {
  const { mounted, closing } = usePresence(open, 120);
  if (!mounted) return null;

  const animClass =
    direction === 'up'
      ? closing
        ? 'popover-up-exit'
        : 'popover-up-enter'
      : closing
      ? 'popover-down-exit'
      : 'popover-down-enter';

  return <div className={`${className} ${animClass}`}>{children}</div>;
}
