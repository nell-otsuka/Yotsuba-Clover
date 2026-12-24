import { swipeCompletes } from '../../utils/swipe';

export type SlideDirection = 1 | -1;

/** Where the banner goes when the finger lifts: the next slide, the previous one, or back. */
export function settleSwipe(dx: number, speed: number, width: number): SlideDirection | 0 {
  const dir: SlideDirection = dx < 0 ? 1 : -1;
  return swipeCompletes(Math.abs(dx), -speed * dir, width) ? dir : 0;
}

export interface SlideMove {
  target: number;
  dir: SlideDirection;
}

/** The slides to draw and their side: 0 is on screen, -1 waits on the left, 1 on the right. */
export function placeSlides(
  current: number,
  count: number,
  move: SlideMove | null
): { index: number; side: -1 | 0 | 1 }[] {
  const placed: { index: number; side: -1 | 0 | 1 }[] = [{ index: current, side: 0 }];
  const add = (index: number, side: SlideDirection) => {
    if (!placed.some((p) => p.index === index || p.side === side)) placed.push({ index, side });
  };
  if (move) add(move.target, move.dir);
  add((current + 1) % count, 1);
  add((current - 1 + count) % count, -1);
  return placed;
}

export function isKeyboardFocusTarget(target: unknown): boolean {
  if (typeof Element === 'undefined' || !(target instanceof Element)) return false;
  try {
    return target.matches(':focus-visible');
  } catch {
    return false;
  }
}
