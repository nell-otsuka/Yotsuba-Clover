import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import type { RefObject, TouchEvent } from 'react';
import { flushSync } from 'react-dom';
import type { SlideDirection, SlideMove } from '../features/home/heroCarouselState';
import { useBannerRotation } from './useBannerRotation';
import { DRAWER_EDGE_PX } from './useSwipeToOpen';

const SLIDE_MS = 420;
/** Finger movement before a touch counts as a swipe or a scroll. */
const SWIPE_START_PX = 6;
/** A finger that rested this long before lifting was not flicking. */
const FLICK_REST_MS = 80;

interface Swipe {
  x: number;
  y: number;
  /** Where the slides were when the finger landed. */
  base: number;
  offset: number;
  axis: 'x' | 'y' | null;
  speed: number;
  lastX: number;
  lastTime: number;
}

interface UseHeroCarouselArgs {
  count: number;
  activeIndex: number;
  bannerRotationSec: number;
  onSelect: (index: number) => void;
  onSettleSwipe: (dx: number, speed: number, width: number) => SlideDirection | 0;
}

// The track is moved directly: a render for every finger movement would stutter
function placeTrackOnElement(track: HTMLDivElement | null, x: number | string, animated: boolean) {
  if (!track) return;
  track.getBoundingClientRect();
  track.style.transition = animated
    ? `transform ${SLIDE_MS}ms cubic-bezier(0.22, 1, 0.36, 1)`
    : 'none';
  track.style.transform = `translate3d(${typeof x === 'number' ? `${x}px` : x}, 0, 0)`;
}

function catchTrackPosition(
  track: HTMLDivElement | null,
  move: SlideMove | null,
  onCommitMove: (target: number) => void
): number {
  if (!track) return 0;
  let x = new DOMMatrixReadOnly(getComputedStyle(track).transform).m41;
  if (move) {
    x += move.dir * track.clientWidth;
    flushSync(() => onCommitMove(move.target));
  }
  placeTrackOnElement(track, x, false);
  return x;
}

interface UseHeroSwipeArgs {
  count: number;
  trackRef: RefObject<HTMLDivElement | null>;
  catchTrack: () => number;
  neighbour: (dir: SlideDirection) => number;
  onSettleSwipe: (dx: number, speed: number, width: number) => SlideDirection | 0;
  onMove: (move: SlideMove) => void;
}

function useHeroSwipeHandlers({
  count,
  trackRef,
  catchTrack,
  neighbour,
  onSettleSwipe,
  onMove,
}: UseHeroSwipeArgs) {
  const [touching, setTouching] = useState(false);
  /** The side the finger pulls in, which matters when there are only two slides. */
  const [pullDir, setPullDir] = useState<SlideDirection>(1);
  const swipeRef = useRef<Swipe | null>(null);

  const handleTouchStart = (e: TouchEvent) => {
    if (count < 2 || e.touches.length > 1) return;
    const { clientX: x, clientY: y } = e.touches[0];
    if (x <= DRAWER_EDGE_PX && window.innerWidth < 640) return;
    const base = catchTrack();
    swipeRef.current = {
      x,
      y,
      base,
      offset: base,
      axis: null,
      speed: 0,
      lastX: x,
      lastTime: e.timeStamp,
    };
    setTouching(true);
  };

  const handleTouchMove = (e: TouchEvent) => {
    const swipe = swipeRef.current;
    const track = trackRef.current;
    if (!swipe || !track) return;
    const { clientX: x, clientY: y } = e.touches[0];
    const dx = x - swipe.x;
    const dy = y - swipe.y;
    if (!swipe.axis) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) < SWIPE_START_PX) return;
      swipe.axis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
    }
    if (swipe.axis === 'y') return;

    const elapsed = Math.max(1, e.timeStamp - swipe.lastTime);
    swipe.speed = 0.4 * swipe.speed + 0.6 * ((x - swipe.lastX) / elapsed);
    swipe.lastX = x;
    swipe.lastTime = e.timeStamp;
    swipe.offset = Math.max(-track.clientWidth, Math.min(track.clientWidth, swipe.base + dx));
    if (swipe.offset !== 0) setPullDir(swipe.offset < 0 ? 1 : -1);
    placeTrackOnElement(track, swipe.offset, false);
  };

  const handleTouchEnd = (e: TouchEvent) => {
    const swipe = swipeRef.current;
    if (!swipe) return;
    swipeRef.current = null;
    setTouching(false);
    const speed = e.timeStamp - swipe.lastTime > FLICK_REST_MS ? 0 : swipe.speed;
    const dir =
      e.type === 'touchend' && swipe.axis === 'x'
        ? onSettleSwipe(swipe.offset, speed, trackRef.current?.clientWidth ?? 0)
        : 0;
    if (dir) onMove({ target: neighbour(dir), dir });
    else if (swipe.offset !== 0) placeTrackOnElement(trackRef.current, 0, true);
  };

  return { touching, pullDir, handleTouchStart, handleTouchMove, handleTouchEnd };
}

function useSlideMoveEffect(
  trackRef: RefObject<HTMLDivElement | null>,
  move: SlideMove | null,
  index: number,
  onSelect: (index: number) => void,
  onClear: () => void
) {
  useLayoutEffect(() => {
    if (!move) {
      placeTrackOnElement(trackRef.current, 0, false);
      return;
    }
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    placeTrackOnElement(trackRef.current, `${-100 * move.dir}%`, !still);
    const timer = window.setTimeout(
      () => {
        onClear();
        onSelect(move.target);
      },
      still ? 0 : SLIDE_MS
    );
    return () => window.clearTimeout(timer);
  }, [trackRef, move, index, onSelect, onClear]);
}

export function useHeroCarousel({
  count,
  activeIndex,
  bannerRotationSec,
  onSelect,
  onSettleSwipe,
}: UseHeroCarouselArgs) {
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [move, setMove] = useState<SlideMove | null>(null);
  const trackRef = useRef<HTMLDivElement>(null);

  const index = count > 0 ? activeIndex % count : 0;
  const neighbour = useCallback(
    (dir: SlideDirection) => (index + dir + count) % Math.max(1, count),
    [index, count]
  );

  const clearMove = useCallback(() => setMove(null), []);
  useSlideMoveEffect(trackRef, move, index, onSelect, clearMove);

  /** Holds the slides where they are, even halfway through a change. */
  const catchTrack = () =>
    catchTrackPosition(trackRef.current, move, (target) => {
      setMove(null);
      onSelect(target);
    });

  const goTo = (target: number, dir: SlideDirection) => {
    if (count < 2) return;
    catchTrack();
    setMove({ target, dir });
  };

  const { touching, pullDir, handleTouchStart, handleTouchMove, handleTouchEnd } =
    useHeroSwipeHandlers({
      count,
      trackRef,
      catchTrack,
      neighbour,
      onSettleSwipe,
      onMove: setMove,
    });

  const advance = useCallback(
    () => setMove((current) => current ?? { target: neighbour(1), dir: 1 }),
    [neighbour]
  );

  useBannerRotation({
    slideCount: count,
    activeIndex: index,
    intervalSec: bannerRotationSec,
    paused: hovered || focused || touching,
    onAdvance: advance,
  });

  return {
    trackRef,
    index,
    move,
    pullDir,
    neighbour,
    setHovered,
    setFocused,
    goTo,
    handleTouchStart,
    handleTouchMove,
    handleTouchEnd,
  };
}
