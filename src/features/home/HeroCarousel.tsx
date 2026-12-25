import { TouchEvent, useCallback, useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { ChevronLeft, ChevronRight, Clock, Download, Info, Play } from 'lucide-react';
import { MediaImage } from '../../components/ui/MediaImage';
import { MetaLine } from '../../components/ui/MetaLine';
import { RatingLabel } from '../../components/ui/RatingLabel';
import { useBannerRotation } from '../../hooks/useBannerRotation';
import { DRAWER_EDGE_PX } from '../../hooks/useSwipeToOpen';
import { MediaItem } from '../../types';
import { summarizeDownloads } from '../../utils/downloads';
import {
  formatDurationMinutes,
  formatHeroBadge,
  formatReleaseDate,
  formatResumeCta,
  formatSeriesLength,
  hasSeveralSeasons,
  isMovieFormat,
} from '../../utils/format';
import { isUnreleasedTitle } from '../../utils/mediaFilters';
import {
  isKeyboardFocusTarget,
  placeSlides,
  settleSwipe,
  SlideDirection,
  SlideMove,
} from './heroCarouselState';

interface HeroCarouselProps {
  slides: MediaItem[];
  activeIndex: number;
  bannerRotationSec: number;
  isAdmin: boolean;
  onSelect: (index: number) => void;
  onWatch: (item: MediaItem, epNumber?: number, seasonNumber?: number) => void;
  onOpen: (item: MediaItem) => void;
  onOpenReleases: (item: MediaItem) => void;
}

interface HeroSlideCardProps {
  slide: MediaItem;
  isAdmin: boolean;
  /** 0 is on screen, -1 waits on the left, 1 on the right. */
  side: -1 | 0 | 1;
  onWatch: (item: MediaItem, epNumber?: number, seasonNumber?: number) => void;
  onOpen: (item: MediaItem) => void;
  onOpenReleases: (item: MediaItem) => void;
}

function HeroSlideCard({
  slide,
  isAdmin,
  side,
  onWatch,
  onOpen,
  onOpenReleases,
}: HeroSlideCardProps) {
  const download = summarizeDownloads(slide.downloads);
  const isMultiSeason = hasSeveralSeasons(slide);
  const isUnreleased = isUnreleasedTitle(slide);
  const interactive = side === 0;

  return (
    <div
      aria-hidden={!interactive}
      inert={!interactive || undefined}
      style={{ left: `${side * 100}%` }}
      className="absolute inset-y-0 flex w-full flex-col justify-end"
    >
      <MediaImage
        src={slide.backdrop}
        skeleton={interactive}
        className="pointer-events-none absolute inset-0 h-full w-full"
        imgClassName="h-full w-full object-cover object-[center_25%]"
      />
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#08080b] via-[#08080b]/60 via-25% to-transparent to-70% max-sm:hidden" />
      {/* Hides the picture edge on very wide screens */}
      <div className="pointer-events-none absolute inset-y-0 right-0 hidden w-80 bg-gradient-to-l from-[#08080b] to-transparent min-[1690px]:block" />
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#08080b] via-[#08080b]/20 to-transparent max-sm:via-[#08080b]/60" />

      <div className="relative z-10 flex w-full flex-col justify-end px-3.5 pb-10 pt-6 sm:px-7 sm:pb-6 sm:pr-64 lg:max-w-3xl lg:pb-10 lg:pr-8">
        <div className="mb-3 flex flex-col items-start gap-2 text-xs sm:flex-row sm:gap-2.5 leading-5 text-zinc-300">
          <span className="shrink-0 rounded-md border border-white/15 bg-white/10 px-2 text-[10px] font-bold leading-[18px] tracking-wider text-white">
            {formatHeroBadge(slide.format)}
          </span>
          <MetaLine>
            {formatReleaseDate(slide.releaseDate, slide.year)}
            {formatSeriesLength(slide)}
            {isMovieFormat(slide.format) && slide.runtimeMin > 0 && (
              <span className="inline-flex items-center gap-1 text-zinc-200">
                <Clock className="h-3 w-3 text-zinc-400" />
                {formatDurationMinutes(slide.runtimeMin)}
              </span>
            )}
            {slide.rating > 0 && (
              <RatingLabel
                rating={slide.rating}
                votes={slide.ratingVotes}
                showSource
                className="font-semibold text-white"
              />
            )}
          </MetaLine>
        </div>

        <h1 className="line-clamp-2 pb-[0.12em] font-display text-balance text-3xl font-bold tracking-tight text-white sm:text-4xl lg:text-6xl">
          {slide.title}
        </h1>

        {slide.overview.trim() && (
          <p className="mt-2.5 line-clamp-2 max-w-xl text-sm leading-relaxed text-zinc-300/90 sm:line-clamp-3 lg:mt-4 lg:text-[15px]">
            {slide.overview}
          </p>
        )}

        <div className="mt-5 flex w-full gap-2.5 sm:w-auto sm:flex-wrap sm:items-center">
          {slide.libraryStatus === 'ready' ? (
            <button
              onClick={() => onWatch(slide, slide.resumeEpisode, slide.resumeSeason)}
              className="bg-accent text-accent-fg inline-flex h-10 items-center justify-center gap-2 whitespace-nowrap rounded-xl px-4 text-sm max-sm:h-11 max-sm:min-w-0 max-sm:flex-1 font-semibold shadow-lg transition-colors sm:px-5"
            >
              <Play className="h-4 w-4 shrink-0 fill-current" />
              <span className="truncate">{formatResumeCta(slide, isMultiSeason)}</span>
            </button>
          ) : download && !download.needsAttention ? (
            <button
              onClick={() => onOpen(slide)}
              className="bg-accent text-accent-fg inline-flex h-10 items-center justify-center gap-2 whitespace-nowrap rounded-xl px-4 text-sm max-sm:h-11 max-sm:min-w-0 max-sm:flex-1 font-semibold tabular-nums shadow-lg transition-colors sm:px-5"
            >
              <Download className="h-4 w-4 shrink-0" />
              <span className="truncate">
                {download.progressPct === undefined
                  ? download.label
                  : `Downloading ${download.label}`}
              </span>
            </button>
          ) : isAdmin && !isUnreleased ? (
            <button
              onClick={() => onOpenReleases(slide)}
              className="bg-accent text-accent-fg inline-flex h-10 items-center justify-center gap-2 whitespace-nowrap rounded-xl px-4 text-sm max-sm:h-11 max-sm:min-w-0 max-sm:flex-1 font-semibold shadow-lg transition-colors sm:px-5"
            >
              <Download className="h-4 w-4 shrink-0" />
              <span className="truncate">Pick Release</span>
            </button>
          ) : null}

          <button
            onClick={() => onOpen(slide)}
            className="glass-pill inline-flex h-10 max-sm:h-11 items-center justify-center gap-2 whitespace-nowrap rounded-xl px-4 text-sm font-medium text-zinc-200"
          >
            <Info className="h-4 w-4 shrink-0 text-zinc-400" />
            Details
          </button>
        </div>
      </div>
    </div>
  );
}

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

export function HeroCarousel({
  slides,
  activeIndex,
  bannerRotationSec,
  isAdmin,
  onSelect,
  onWatch,
  onOpen,
  onOpenReleases,
}: HeroCarouselProps) {
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [touching, setTouching] = useState(false);
  const [move, setMove] = useState<SlideMove | null>(null);
  /** The side the finger pulls in, which matters when there are only two slides. */
  const [pullDir, setPullDir] = useState<SlideDirection>(1);
  const trackRef = useRef<HTMLDivElement>(null);
  const swipeRef = useRef<Swipe | null>(null);

  const count = slides.length;
  const index = count > 0 ? activeIndex % count : 0;
  const neighbour = useCallback(
    (dir: SlideDirection) => (index + dir + count) % Math.max(1, count),
    [index, count]
  );

  // The track is moved directly: a render for every finger movement would stutter
  const placeTrack = (x: number | string, animated: boolean) => {
    const track = trackRef.current;
    if (!track) return;
    track.getBoundingClientRect();
    track.style.transition = animated
      ? `transform ${SLIDE_MS}ms cubic-bezier(0.22, 1, 0.36, 1)`
      : 'none';
    track.style.transform = `translate3d(${typeof x === 'number' ? `${x}px` : x}, 0, 0)`;
  };

  useLayoutEffect(() => {
    if (!move) {
      placeTrack(0, false);
      return;
    }
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    placeTrack(`${-100 * move.dir}%`, !still);
    const timer = window.setTimeout(
      () => {
        setMove(null);
        onSelect(move.target);
      },
      still ? 0 : SLIDE_MS
    );
    return () => window.clearTimeout(timer);
  }, [move, index, onSelect]);

  /** Holds the slides where they are, even halfway through a change. */
  const catchTrack = (): number => {
    const track = trackRef.current;
    if (!track) return 0;
    let x = new DOMMatrixReadOnly(getComputedStyle(track).transform).m41;
    if (move) {
      x += move.dir * track.clientWidth;
      flushSync(() => {
        setMove(null);
        onSelect(move.target);
      });
    }
    placeTrack(x, false);
    return x;
  };

  const goTo = (target: number, dir: SlideDirection) => {
    if (count < 2) return;
    catchTrack();
    setMove({ target, dir });
  };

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
    placeTrack(swipe.offset, false);
  };

  const handleTouchEnd = (e: TouchEvent) => {
    const swipe = swipeRef.current;
    if (!swipe) return;
    swipeRef.current = null;
    setTouching(false);
    const speed = e.timeStamp - swipe.lastTime > FLICK_REST_MS ? 0 : swipe.speed;
    const dir =
      e.type === 'touchend' && swipe.axis === 'x'
        ? settleSwipe(swipe.offset, speed, trackRef.current?.clientWidth ?? 0)
        : 0;
    if (dir) setMove({ target: neighbour(dir), dir });
    else if (swipe.offset !== 0) placeTrack(0, true);
  };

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

  if (count === 0) return null;

  const shownIndex = move?.target ?? index;
  const placed = placeSlides(index, count, move ?? { target: neighbour(pullDir), dir: pullDir })
    .filter((p) => slides[p.index])
    // A fixed order keeps the pictures in place in the page, so none of them loads again
    .sort((a, b) => a.index - b.index);

  return (
    <section
      aria-label="Showcase"
      data-own-swipes="inner"
      onPointerEnter={(e) => setHovered(e.pointerType === 'mouse')}
      onPointerLeave={() => setHovered(false)}
      onFocus={(e) => {
        if (isKeyboardFocusTarget(e.target)) {
          setFocused(true);
        }
      }}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          setFocused(false);
        }
      }}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      onTouchCancel={handleTouchEnd}
      className="relative -mx-3.5 -mt-4 touch-pan-y overflow-hidden bg-[#08080b] sm:-mx-7 sm:-mt-6"
    >
      <div className="relative h-[452px] w-full overflow-hidden sm:h-[456px] lg:h-[clamp(440px,calc(68vh-64px),656px)]">
        <div ref={trackRef} className="absolute inset-0 will-change-transform">
          {placed.map(({ index: i, side }) => (
            <HeroSlideCard
              key={slides[i].id}
              slide={slides[i]}
              isAdmin={isAdmin}
              side={side}
              onWatch={onWatch}
              onOpen={onOpen}
              onOpenReleases={onOpenReleases}
            />
          ))}
        </div>

        {count > 1 && (
          <div className="absolute inset-x-0 bottom-0 z-20 flex items-center justify-center sm:inset-x-auto sm:bottom-6 sm:right-7 sm:gap-1 lg:bottom-10">
            <button
              type="button"
              onClick={() => goTo((shownIndex - 1 + count) % count, -1)}
              aria-label="Previous showcase"
              className="hidden h-10 w-10 items-center justify-center text-zinc-400 transition-colors hover:text-white sm:flex"
            >
              <ChevronLeft className="h-5 w-5" />
            </button>
            {slides.map((slide, i) => (
              <button
                key={slide.id}
                type="button"
                onClick={() => i !== shownIndex && goTo(i, i > shownIndex ? 1 : -1)}
                aria-label={`Show ${slide.title}`}
                aria-current={i === shownIndex}
                className="group flex h-10 items-center px-1"
              >
                <span
                  className={`h-1.5 rounded-full transition-[width,background-color] duration-300 ${
                    i === shownIndex ? 'bg-accent w-6' : 'w-1.5 bg-white/30 group-hover:bg-white/60'
                  }`}
                />
              </button>
            ))}
            <button
              type="button"
              onClick={() => goTo((shownIndex + 1) % count, 1)}
              aria-label="Next showcase"
              className="hidden h-10 w-10 items-center justify-center text-zinc-400 transition-colors hover:text-white sm:flex"
            >
              <ChevronRight className="h-5 w-5" />
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
