/** Share of the width or height a slow drag has to cover to count. */
const DRAG_SHARE = 0.3;
/** Speed in px per ms from which a short flick is enough. */
const FLICK_SPEED = 0.35;

/** Whether a swipe goes through when the finger lifts. Distance and speed count towards its goal. */
export function swipeCompletes(distance: number, speed: number, size: number): boolean {
  if (distance <= 0 || size <= 0) return false;
  // A flick the other way at the end takes the swipe back
  if (speed <= -FLICK_SPEED) return false;
  return speed >= FLICK_SPEED || distance >= size * DRAG_SHARE;
}
