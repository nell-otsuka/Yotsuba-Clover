import { AnimationEvent, useCallback, useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  Info,
  Play,
  Star,
} from 'lucide-react';
import { MediaImage } from '../../components/ui/MediaImage';
import { MetaLine } from '../../components/ui/MetaLine';
import { useBannerRotation } from '../../hooks/useBannerRotation';
import { MediaItem } from '../../types';
import { summarizeDownloads } from '../../utils/downloads';
import {
  formatDurationMinutes,
  formatHeroBadge,
  formatReleaseDate,
  formatResumeCta,
} from '../../utils/format';
import { isUnreleasedTitle } from '../../utils/mediaFilters';
import {
  isKeyboardFocusTarget,
  nextSlideTransition,
  SlideTransition,
} from './heroCarouselState';

interface HeroCarouselProps {
  slides: MediaItem[];
  activeIndex: number;
  bannerRotationSec: number;
  isAdmin: boolean;
  onPrev: () => void;
  onNext: () => void;
  onWatch: (item: MediaItem, epNumber?: number, seasonNumber?: number) => void;
  onOpen: (item: MediaItem) => void;
  onOpenReleases: (item: MediaItem) => void;
}

interface HeroSlideCardProps {
  slide: MediaItem;
  isAdmin: boolean;
  interactive: boolean;
  className: string;
  onAnimationEnd?: (e: AnimationEvent<HTMLDivElement>) => void;
  onWatch: (item: MediaItem, epNumber?: number, seasonNumber?: number) => void;
  onOpen: (item: MediaItem) => void;
  onOpenReleases: (item: MediaItem) => void;
}

function HeroSlideCard({
  slide,
  isAdmin,
  interactive,
  className,
  onAnimationEnd,
  onWatch,
  onOpen,
  onOpenReleases,
}: HeroSlideCardProps) {
  const download = summarizeDownloads(slide.downloads);
  const isMultiSeason = (slide.seasonsCount || 1) > 1;
  const isUnreleased = isUnreleasedTitle(slide);

  return (
    <div
      aria-hidden={!interactive}
      inert={!interactive || undefined}
      onAnimationEnd={onAnimationEnd}
      className={`absolute inset-0 flex flex-col justify-end ${className}`}
    >
      <MediaImage
        src={slide.backdrop}
        skeleton={interactive}
        className="pointer-events-none absolute inset-0 h-full w-full"
        imgClassName="h-full w-full object-cover object-[center_25%]"
      />
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#08080b] via-[#08080b]/60 via-25% to-transparent to-70% max-sm:hidden" />
      {/* Keeps the header readable, and hides the picture edge on very wide screens */}
      <div className="pointer-events-none absolute inset-x-0 top-0 h-32 bg-gradient-to-b from-[#08080b]/80 to-transparent" />
      <div className="pointer-events-none absolute inset-y-0 right-0 hidden w-80 bg-gradient-to-l from-[#08080b] to-transparent min-[1690px]:block" />
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#08080b] via-[#08080b]/20 to-transparent max-sm:via-[#08080b]/60" />

      <div className="relative z-10 flex w-full flex-col justify-end px-3.5 pb-1 pt-6 sm:px-7 sm:pb-6 sm:pr-44 lg:max-w-3xl lg:pb-10 lg:pr-8">
        <div className="mb-3 flex items-start gap-2.5 text-xs leading-5 text-zinc-300">
          <span className="shrink-0 rounded-md border border-white/15 bg-white/10 px-2 text-[10px] font-bold leading-[18px] tracking-wider text-white">
            {formatHeroBadge(slide.format)}
          </span>
          <MetaLine>
            {formatReleaseDate(slide.releaseDate, slide.year)}
            {(slide.episodesCount ?? 0) > 0 && <span>{slide.episodesCount} Episodes</span>}
            {slide.runtimeMin > 0 && (
              <span className="inline-flex items-center gap-1 text-zinc-200">
                <Clock className="h-3 w-3 text-zinc-400" />
                {formatDurationMinutes(slide.runtimeMin)}
              </span>
            )}
            {slide.rating > 0 && (
              <span className="inline-flex items-center gap-1 font-semibold text-white">
                <Star className="h-3 w-3 fill-white text-white" />
                {slide.rating.toFixed(1)}
              </span>
            )}
          </MetaLine>
        </div>

        <h1 className="line-clamp-2 font-display text-balance text-3xl font-bold tracking-tight text-white sm:text-4xl lg:text-6xl">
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

/** How far a finger moves sideways to change the slide. */
const SWIPE_PX = 40;

export function HeroCarousel({
  slides,
  activeIndex,
  bannerRotationSec,
  isAdmin,
  onPrev,
  onNext,
  onWatch,
  onOpen,
  onOpenReleases,
}: HeroCarouselProps) {
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const swipeRef = useRef({ x: 0, y: 0 });
  const [navDir, setNavDir] = useState<1 | -1>(1);

  const count = slides.length;
  const safeIndex = count > 0 ? activeIndex % count : 0;
  const slideKey = slides.map((s) => s.id).join(',');
  const activeId = slides[safeIndex]?.id ?? '';

  const [transition, setTransition] = useState<SlideTransition>({
    slideKey,
    activeId,
    current: safeIndex,
    previous: null,
    dir: 1,
    seq: 0,
  });

  const nextTransition = nextSlideTransition(transition, {
    slideKey,
    safeIndex,
    activeId,
    dir: navDir,
  });
  if (nextTransition !== transition) {
    setTransition(nextTransition);
  }

  const handlePrev = useCallback(() => {
    setNavDir(-1);
    onPrev();
  }, [onPrev]);

  const handleNext = useCallback(() => {
    setNavDir(1);
    onNext();
  }, [onNext]);

  useBannerRotation({
    slideCount: count,
    activeIndex: safeIndex,
    intervalSec: bannerRotationSec,
    paused: hovered || focused,
    onAdvance: handleNext,
  });

  // Preload both adjacent backdrops ahead of manual or automatic navigation
  useEffect(() => {
    if (count <= 1) return;
    const candidates = [slides[(safeIndex + 1) % count], slides[(safeIndex - 1 + count) % count]];
    for (const slide of candidates) {
      if (!slide?.backdrop) continue;
      const img = new Image();
      img.src = slide.backdrop;
    }
  }, [slides, safeIndex, count]);

  if (count === 0) return null;

  const activeSlide = slides[transition.current] ?? slides[safeIndex];
  const previousSlide =
    transition.previous !== null && transition.previous !== transition.current
      ? slides[transition.previous]
      : null;

  const inClass = previousSlide
    ? transition.dir === 1
      ? 'hero-slide-in-next'
      : 'hero-slide-in-prev'
    : '';
  const outClass = previousSlide
    ? transition.dir === 1
      ? 'hero-slide-out-next'
      : 'hero-slide-out-prev'
    : '';
  const activeSeq = transition.seq;

  return (
    <section
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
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
      onTouchStart={(e) => {
        swipeRef.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
      }}
      onTouchEnd={(e) => {
        const dx = e.changedTouches[0].clientX - swipeRef.current.x;
        const dy = e.changedTouches[0].clientY - swipeRef.current.y;
        if (count < 2 || Math.abs(dx) < SWIPE_PX || Math.abs(dx) < Math.abs(dy)) return;
        if (dx < 0) handleNext();
        else handlePrev();
      }}
      className="relative -mx-3.5 -mt-[72px] overflow-hidden bg-[#08080b] sm:-mx-7 sm:-mt-[88px]"
    >
      <div className="relative h-[486px] w-full overflow-hidden sm:h-[520px] lg:h-[clamp(500px,68vh,720px)]">
        {previousSlide && (
          <HeroSlideCard
            key={`out-${activeSeq}-${previousSlide.id}`}
            slide={previousSlide}
            isAdmin={isAdmin}
            interactive={false}
            className={`z-0 ${outClass}`}
            onWatch={onWatch}
            onOpen={onOpen}
            onOpenReleases={onOpenReleases}
          />
        )}

        <HeroSlideCard
          key={`in-${activeSlide.id}`}
          slide={activeSlide}
          isAdmin={isAdmin}
          interactive
          className={`z-10 ${inClass}`}
          onAnimationEnd={(e) => {
            if (e.target !== e.currentTarget) return;
            setTransition((t) => (t.seq === activeSeq ? { ...t, previous: null } : t));
          }}
          onWatch={onWatch}
          onOpen={onOpen}
          onOpenReleases={onOpenReleases}
        />

        {count > 1 && (
          <div className="absolute right-3.5 top-[72px] z-20 sm:top-auto flex items-center gap-1.5 sm:bottom-7 sm:right-8">
            <button
              type="button"
              onClick={handlePrev}
              aria-label="Previous showcase"
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/12 bg-black/60 text-zinc-300 backdrop-blur-md transition-colors hover:border-white/25 hover:bg-white/15 hover:text-white"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <span className="flex h-8 min-w-[48px] items-center justify-center rounded-lg border border-white/10 bg-black/60 px-2 font-mono text-[11px] text-zinc-300 tabular-nums backdrop-blur-md">
              {safeIndex + 1} / {count}
            </span>
            <button
              type="button"
              onClick={handleNext}
              aria-label="Next showcase"
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/12 bg-black/60 text-zinc-300 backdrop-blur-md transition-colors hover:border-white/25 hover:bg-white/15 hover:text-white"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
