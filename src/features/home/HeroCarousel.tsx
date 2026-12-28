import { ChevronLeft, ChevronRight, Info } from 'lucide-react';
import { BannerImage } from '../../components/ui/BannerImage';
import { SECONDARY_BUTTON_CLASS } from '../../components/ui/buttonClasses';
import { MediaMetaBar } from '../../components/ui/MediaMetaBar';
import { WatchButton } from '../../components/ui/WatchButton';
import { useHeroCarousel } from '../../hooks/useHeroCarousel';
import type { MediaItem } from '../../types';
import { formatReadableType } from '../../utils/format';
import { canWatch } from '../../utils/watchAction';
import { isKeyboardFocusTarget, placeSlides, settleSwipe } from './heroCarouselState';

interface HeroCarouselProps {
  slides: MediaItem[];
  activeIndex: number;
  bannerRotationSec: number;
  onSelect: (index: number) => void;
  onWatch: (item: MediaItem) => void;
  onOpen: (item: MediaItem) => void;
}

interface HeroSlideCardProps {
  slide: MediaItem;
  /** 0 is on screen, -1 waits on the left, 1 on the right. */
  side: -1 | 0 | 1;
  onWatch: (item: MediaItem) => void;
  onOpen: (item: MediaItem) => void;
}

function HeroSlideCard({ slide, side, onWatch, onOpen }: HeroSlideCardProps) {
  const isPlayable = canWatch(slide);
  const interactive = side === 0;

  return (
    <div
      aria-hidden={!interactive}
      inert={!interactive || undefined}
      style={{ left: `${side * 100}%` }}
      className="absolute inset-y-0 flex w-full flex-col justify-end"
    >
      <BannerImage src={slide.backdrop} skeleton={interactive} />
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-obsidian via-obsidian/60 via-25% to-transparent to-70% max-sm:hidden" />
      {/* Hides the picture edge on very wide screens */}
      <div className="pointer-events-none absolute inset-y-0 right-0 hidden w-80 bg-gradient-to-l from-obsidian to-transparent min-[1690px]:block" />
      <div className="pointer-events-none absolute inset-x-0 bottom-0 top-14 bg-gradient-to-t from-obsidian via-obsidian/20 to-transparent max-sm:via-obsidian/60 sm:top-16" />

      <div className="relative z-10 flex w-full flex-col justify-end px-3.5 pb-10 pt-6 sm:px-7 sm:pb-6 sm:pr-64 lg:max-w-3xl lg:pb-10 lg:pr-8">
        <div className="mb-3 flex flex-col items-start gap-2 text-xs sm:flex-row sm:gap-2.5 leading-5 text-zinc-300">
          <span className="shrink-0 rounded-md border border-white/15 bg-white/10 px-2 text-[10px] font-bold uppercase leading-[18px] tracking-wider text-white">
            {formatReadableType(slide.format)}
          </span>
          <MediaMetaBar item={slide} />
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
          {isPlayable && <WatchButton item={slide} onWatch={onWatch} />}
          <button
            type="button"
            onClick={() => onOpen(slide)}
            className={`${SECONDARY_BUTTON_CLASS} ${isPlayable ? '' : 'max-sm:flex-1'}`}
          >
            <Info className="h-4 w-4 shrink-0 text-zinc-400" />
            Details
          </button>
        </div>
      </div>
    </div>
  );
}

export function HeroCarousel({
  slides,
  activeIndex,
  bannerRotationSec,
  onSelect,
  onWatch,
  onOpen,
}: HeroCarouselProps) {
  const count = slides.length;
  const {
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
  } = useHeroCarousel({
    count,
    activeIndex,
    bannerRotationSec,
    onSelect,
    onSettleSwipe: settleSwipe,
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
      className="relative -mx-3.5 -mt-[72px] touch-pan-y overflow-hidden bg-obsidian sm:-mx-7 sm:-mt-[88px]"
    >
      <div className="relative h-[508px] w-full overflow-hidden sm:h-[520px] lg:h-[clamp(504px,68vh,720px)]">
        <div ref={trackRef} className="absolute inset-0 will-change-transform">
          {placed.map(({ index: i, side }) => (
            <HeroSlideCard
              key={slides[i].id}
              slide={slides[i]}
              side={side}
              onWatch={onWatch}
              onOpen={onOpen}
            />
          ))}
        </div>

        {count > 1 && (
          <div className="absolute inset-x-0 bottom-0 z-20 flex items-center justify-center sm:inset-x-auto sm:bottom-6 sm:right-7 sm:gap-1 lg:bottom-10">
            <button
              type="button"
              onClick={() => goTo((shownIndex - 1 + count) % count, -1)}
              aria-label="Previous Title"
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
                className="group flex h-11 min-w-7 items-center justify-center px-1.5 pointer-coarse:min-w-11"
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
              aria-label="Next Title"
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
