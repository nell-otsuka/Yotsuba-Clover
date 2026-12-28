import { swipeCompletes } from '../utils/swipe';

export interface SwipeSample {
  distance: number;
  time: number;
  speed: number;
}

export const INITIAL_SWIPE_SAMPLE: SwipeSample = { distance: 0, time: 0, speed: 0 };

/** Tracks swipe distance and instantaneous velocity (px/ms) across touchmove events. */
export function advanceSwipeSample(
  prev: SwipeSample,
  distance: number,
  timeStamp: number
): SwipeSample {
  const elapsed = timeStamp - prev.time;
  const speed = elapsed > 0 ? (distance - prev.distance) / elapsed : prev.speed;
  return { distance, time: timeStamp, speed };
}

/** Returns whether a gesture completed, ignoring velocity when the finger rested before lifting. */
export function didSwipeComplete(
  event: TouchEvent,
  sample: SwipeSample,
  size: number
): boolean {
  const flick = event.timeStamp - sample.time > 120 ? 0 : sample.speed;
  return event.type === 'touchend' && swipeCompletes(sample.distance, flick, size);
}

/** Clears inline transition/transform/opacity styles applied while tracking a finger. */
export function clearSwipeStyles(elements: Array<HTMLElement | null>): void {
  for (const el of elements) {
    if (!el) continue;
    el.style.transition = '';
    el.style.transform = '';
    el.style.opacity = '';
  }
}
