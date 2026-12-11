import { useEffect, useState } from 'react';

interface UseBannerRotationOptions {
  slideCount: number;
  activeIndex: number;
  intervalSec: number;
  paused: boolean;
  onAdvance: () => void;
}

function readReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Advances the collection banner on a fixed interval.
 * Clearing the timeout whenever paused or activeIndex changes guarantees
 * the timer restarts from 0 on hover/focus leave and on manual navigation.
 */
export function useBannerRotation({
  slideCount,
  activeIndex,
  intervalSec,
  paused,
  onAdvance,
}: UseBannerRotationOptions): void {
  const [hidden, setHidden] = useState(() =>
    typeof document !== 'undefined' ? document.hidden : false
  );
  const [reducedMotion, setReducedMotion] = useState(readReducedMotion);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const onVisibility = () => setHidden(document.hidden);
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = () => setReducedMotion(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    if (slideCount <= 1 || intervalSec <= 0 || paused || hidden || reducedMotion) {
      return;
    }
    const timer = window.setTimeout(onAdvance, intervalSec * 1000);
    return () => window.clearTimeout(timer);
  }, [slideCount, activeIndex, intervalSec, paused, hidden, reducedMotion, onAdvance]);
}
