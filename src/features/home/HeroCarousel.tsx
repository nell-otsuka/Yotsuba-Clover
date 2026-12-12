import { useEffect, useState } from 'react';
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
import { useBannerRotation } from '../../hooks/useBannerRotation';
import { MediaItem } from '../../types';
import { summarizeDownloads } from '../../utils/downloads';
import { formatDurationMinutes, formatHeroBadge, formatResumeCta } from '../../utils/format';

interface HeroCarouselProps {
  slides: MediaItem[];
  activeIndex: number;
  bannerRotationSec: number;
  isAdmin: boolean;
  onPrev: () => void;
  onNext: () => void;
  onWatch: (item: MediaItem, epNumber?: number, seasonNumber?: number) => void;
  onOpen: (item: MediaItem) => void;
  onQuickDownload: (item: MediaItem) => void;
  onOpenReleases: (item: MediaItem) => void;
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
  onQuickDownload,
  onOpenReleases,
}: HeroCarouselProps) {
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);

  const count = slides.length;
  const safeIndex = count > 0 ? activeIndex % count : 0;

  useBannerRotation({
    slideCount: count,
    activeIndex: safeIndex,
    intervalSec: bannerRotationSec,
    paused: hovered || focused,
    onAdvance: onNext,
  });

  // Preload the next backdrop ahead of the transition so the banner never flashes
  useEffect(() => {
    if (count <= 1) return;
    const nextSlide = slides[(safeIndex + 1) % count];
    if (!nextSlide?.backdrop) return;
    const img = new Image();
    img.src = nextSlide.backdrop;
  }, [slides, safeIndex, count]);

  if (count === 0) return null;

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
      <div className="relative flex h-[370px] w-full flex-col justify-end sm:h-[390px] lg:h-[410px]">
        {slides.map((slide, idx) => (
          <img
            key={slide.id}
            src={slide.backdrop}
            alt={idx === safeIndex ? slide.title : ''}
            aria-hidden={idx !== safeIndex}
            className={`pointer-events-none absolute inset-0 h-full w-full object-cover object-center transition-opacity duration-700 ease-in-out motion-reduce:transition-none ${
              idx === safeIndex ? 'opacity-100' : 'opacity-0'
            }`}
          />
        ))}
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#08080b] via-[#08080b]/75 to-transparent" />
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#08080b] via-[#08080b]/25 to-[#08080b]/30" />

        <div className="relative z-10 grid w-full items-end px-6 pb-16 pt-6 sm:px-8 sm:pb-7 sm:pr-44 lg:max-w-2xl lg:pr-8">
          {slides.map((slide, idx) => {
            const active = idx === safeIndex;
            const download = summarizeDownloads(slide.downloads);
            const isMultiSeason = (slide.seasonsCount || 1) > 1;

            return (
              <div
                key={slide.id}
                aria-hidden={!active}
                inert={!active || undefined}
                className={`col-start-1 row-start-1 flex flex-col justify-end transition-opacity ease-out motion-reduce:transition-none ${
                  active
                    ? 'z-10 opacity-100 delay-150 duration-500'
                    : 'pointer-events-none z-0 opacity-0 delay-0 duration-200'
                }`}
              >
                <div className="mb-3 flex flex-wrap items-center gap-2 text-xs text-zinc-300">
                  <span className="rounded-md border border-white/15 bg-white/10 px-2 py-0.5 text-[10px] font-bold tracking-wider text-white">
                    {formatHeroBadge(slide.format)}
                  </span>
                  <span>{slide.year}</span>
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

                <p className="mt-2.5 line-clamp-2 text-sm leading-relaxed text-zinc-300/90 sm:line-clamp-3">
                  {slide.overview}
                </p>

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
                  ) : isAdmin ? (
                    <>
                      <button
                        onClick={() => onQuickDownload(slide)}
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
            );
          })}
        </div>

        {count > 1 && (
          <div className="absolute bottom-5 right-6 z-20 flex items-center gap-1.5 sm:bottom-7 sm:right-8">
            <button
              type="button"
              onClick={onPrev}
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
              onClick={onNext}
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
