import { useCallback, useEffect, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  Info,
  Play,
  SlidersHorizontal,
  Star,
} from 'lucide-react';
import { MediaImage } from '../../components/ui/MediaImage';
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

interface HeroCarouselProps {
  slides: MediaItem[];
  activeIndex: number;
  bannerRotationSec: number;
  isAdmin: boolean;
  onPrev: () => void;
  onNext: () => void;
  onWatch: (item: MediaItem, epNumber?: number, seasonNumber?: number) => void;
  onOpen: (item: MediaItem) => void;
  onDownload: (item: MediaItem) => void;
  onOpenReleases: (item: MediaItem) => void;
}

interface SlideTransition {
  slideKey: string;
  current: number;
  previous: number | null;
  dir: 1 | -1;
  seq: number;
}

interface HeroSlideCardProps {
  slide: MediaItem;
  isAdmin: boolean;
  interactive: boolean;
  className: string;
  onAnimationEnd?: () => void;
  onWatch: (item: MediaItem, epNumber?: number, seasonNumber?: number) => void;
  onOpen: (item: MediaItem) => void;
  onDownload: (item: MediaItem) => void;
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
  onDownload,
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
        imgClassName="h-full w-full object-cover object-center"
      />
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#08080b] via-[#08080b]/75 to-transparent" />
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#08080b] via-[#08080b]/25 to-[#08080b]/30" />

      <div className="relative z-10 flex w-full flex-col justify-end px-6 pb-16 pt-6 sm:px-8 sm:pb-7 sm:pr-44 lg:max-w-2xl lg:pr-8">
        <div className="mb-3 flex flex-wrap items-center gap-2 text-xs text-zinc-300">
          <span className="rounded-md border border-white/15 bg-white/10 px-2 py-0.5 text-[10px] font-bold tracking-wider text-white">
            {formatHeroBadge(slide.format)}
          </span>
          <span>{formatReleaseDate(slide.releaseDate, slide.year)}</span>
          {slide.episodesCount && (
            <>
              <span className="text-zinc-600">•</span>
              <span>{slide.episodesCount} Episodes</span>
            </>
          )}
          {slide.runtimeMin > 0 && (
            <>
              <span className="text-zinc-600">•</span>
              <span className="inline-flex items-center gap-1 text-zinc-200">
                <Clock className="h-3 w-3 text-zinc-400" />
                {formatDurationMinutes(slide.runtimeMin)}
              </span>
            </>
          )}
          <span className="text-zinc-600">•</span>
          <span className="inline-flex items-center gap-1 font-semibold text-white">
            <Star className="h-3 w-3 fill-white text-white" />
            {slide.rating.toFixed(1)}
          </span>
        </div>

        <h1 className="line-clamp-2 font-display text-2xl font-bold tracking-tight text-white sm:text-4xl">
          {slide.title}
        </h1>

        {slide.overview.trim() && (
          <p className="mt-2.5 line-clamp-2 text-sm leading-relaxed text-zinc-300/90 sm:line-clamp-3">
            {slide.overview}
          </p>
        )}

        <div className="mt-5 flex flex-wrap items-center gap-2.5">
          {slide.libraryStatus === 'ready' ? (
            <button
              onClick={() => onWatch(slide, slide.resumeEpisode, slide.resumeSeason)}
              className="bg-accent text-accent-fg inline-flex h-10 items-center gap-2 rounded-xl px-5 text-sm font-semibold shadow-lg transition-colors"
            >
              <Play className="h-4 w-4 fill-current" />
              {formatResumeCta(slide, isMultiSeason)}
            </button>
          ) : download && !download.needsAttention ? (
            <button
              onClick={() => onOpen(slide)}
              className="bg-accent text-accent-fg inline-flex h-10 items-center gap-2 rounded-xl px-5 text-sm font-semibold tabular-nums shadow-lg transition-colors"
            >
              <Download className="h-4 w-4" />
              {download.progressPct === undefined
                ? download.label
                : `Downloading ${download.label}`}
            </button>
          ) : isAdmin && !isUnreleased ? (
            <>
              <button
                onClick={() => onDownload(slide)}
                className="bg-accent text-accent-fg inline-flex h-10 items-center gap-2 rounded-xl px-5 text-sm font-semibold shadow-lg transition-colors"
              >
                <Download className="h-4 w-4" />
                Download
              </button>
              <button
                onClick={() => onOpenReleases(slide)}
                className="glass-pill inline-flex h-10 items-center gap-2 rounded-xl px-4 text-sm font-medium text-zinc-100"
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                Pick Release
              </button>
            </>
          ) : null}

          <button
            onClick={() => onOpen(slide)}
            className="glass-pill inline-flex h-10 items-center gap-2 rounded-xl px-4 text-sm font-medium text-zinc-200"
          >
            <Info className="h-4 w-4 text-zinc-400" />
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
  isAdmin,
  onPrev,
  onNext,
  onWatch,
  onOpen,
  onDownload,
  onOpenReleases,
}: HeroCarouselProps) {
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [navDir, setNavDir] = useState<1 | -1>(1);

  const count = slides.length;
  const safeIndex = count > 0 ? activeIndex % count : 0;
  const slideKey = slides.map((s) => s.id).join(',');

  const [transition, setTransition] = useState<SlideTransition>({
    slideKey,
    current: safeIndex,
    previous: null,
    dir: 1,
    seq: 0,
  });

  if (slideKey !== transition.slideKey) {
    setTransition({ slideKey, current: safeIndex, previous: null, dir: 1, seq: transition.seq + 1 });
  } else if (safeIndex !== transition.current) {
    setTransition({
      slideKey,
      current: safeIndex,
      previous: transition.current,
      dir: navDir,
      seq: transition.seq + 1,
    });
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
      onFocus={() => setFocused(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          setFocused(false);
        }
      }}
      className="relative overflow-hidden rounded-2xl border border-white/[0.08] bg-zinc-950 shadow-[0_24px_60px_-24px_rgba(0,0,0,0.9)]"
    >
      <div className="relative h-[370px] w-full overflow-hidden sm:h-[390px] lg:h-[410px]">
        {previousSlide && (
          <HeroSlideCard
            key={`out-${activeSeq}-${previousSlide.id}`}
            slide={previousSlide}
            isAdmin={isAdmin}
            interactive={false}
            className={`z-0 ${outClass}`}
            onWatch={onWatch}
            onOpen={onOpen}
            onDownload={onDownload}
            onOpenReleases={onOpenReleases}
          />
        )}

        <HeroSlideCard
          key={`in-${activeSeq}-${activeSlide.id}`}
          slide={activeSlide}
          isAdmin={isAdmin}
          interactive
          className={`z-10 ${inClass}`}
          onAnimationEnd={() =>
            setTransition((t) => (t.seq === activeSeq ? { ...t, previous: null } : t))
          }
          onWatch={onWatch}
          onOpen={onOpen}
          onDownload={onDownload}
          onOpenReleases={onOpenReleases}
        />

        {count > 1 && (
          <div className="absolute bottom-5 right-6 z-20 flex items-center gap-1.5 sm:bottom-7 sm:right-8">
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
