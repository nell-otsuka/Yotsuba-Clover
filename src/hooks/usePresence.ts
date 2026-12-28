import { useEffect, useRef, useState } from 'react';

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

/**
 * Keeps the last non-null value available while a modal or sheet plays its exit
 * transition so its contents do not vanish before unmounting.
 */
export function useLatchedPresence<T>(value: T | null, exitDurationMs = 180) {
  const lastRef = useRef(value);
  if (value !== null) lastRef.current = value;
  const { mounted, closing } = usePresence(value !== null, exitDurationMs);
  return {
    shown: value ?? lastRef.current,
    mounted,
    closing,
  };
}
