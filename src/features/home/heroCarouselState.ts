export interface SlideTransition {
  slideKey: string;
  activeId: string;
  current: number;
  previous: number | null;
  dir: 1 | -1;
  seq: number;
}

export function nextSlideTransition(
  prev: SlideTransition,
  opts: { slideKey: string; safeIndex: number; activeId: string; dir: 1 | -1 }
): SlideTransition {
  const { slideKey, safeIndex, activeId, dir } = opts;
  if (slideKey !== prev.slideKey) {
    // Keep the active slide mounted without incrementing seq when background refreshes
    // reorder or update other slides while the same slide ID remains active.
    if (activeId === prev.activeId) {
      return {
        ...prev,
        slideKey,
        current: safeIndex,
        previous: null,
      };
    }
    return {
      slideKey,
      activeId,
      current: safeIndex,
      previous: null,
      dir: 1,
      seq: prev.seq + 1,
    };
  }
  if (safeIndex !== prev.current) {
    return {
      slideKey,
      activeId,
      current: safeIndex,
      previous: prev.current,
      dir,
      seq: prev.seq + 1,
    };
  }
  return prev;
}

export function isKeyboardFocusTarget(target: unknown): boolean {
  if (typeof Element === 'undefined' || !(target instanceof Element)) return false;
  try {
    return target.matches(':focus-visible');
  } catch {
    return false;
  }
}
