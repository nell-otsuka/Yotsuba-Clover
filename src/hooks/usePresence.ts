import { useEffect, useState } from 'react';

/**
 * Keeps a floating surface (modal, dropdown, popover) mounted briefly while
 * its CSS exit animation finishes so close transitions feel as smooth as open.
 */
export function usePresence(open: boolean, exitDurationMs = 130) {
  const [mounted, setMounted] = useState(open);

  useEffect(() => {
    if (open) {
      setMounted(true);
      return;
    }
    const timer = window.setTimeout(() => setMounted(false), exitDurationMs);
    return () => window.clearTimeout(timer);
  }, [open, exitDurationMs]);

  return {
    mounted: open || mounted,
    closing: !open && mounted,
  };
}
