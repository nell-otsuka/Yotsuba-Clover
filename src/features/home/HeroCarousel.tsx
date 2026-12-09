import {
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  Info,
  Play,
  RefreshCw,
  SlidersHorizontal,
  Star,
} from 'lucide-react';
import { MediaItem } from '../../types';
import { clampDownloadPct, formatHeroBadge, formatResumeCta } from '../../utils/format';

interface HeroCarouselProps {
  slides: MediaItem[];
  activeIndex: number;
  isAdmin: boolean;
  canDirectDownload: boolean;
  onPrev: () => void;
  onNext: () => void;
  onWatch: (item: MediaItem, epNumber?: number, seasonNumber?: number) => void;
  onOpen: (item: MediaItem) => void;
  onQuickDownload: (item: MediaItem) => void;
  onOpenReleases: (item: MediaItem) => void;
  onSwapTorrent: (item: MediaItem) => void;
}

export function HeroCarousel({
  slides,
  activeIndex,
  isAdmin,
  canDirectDownload,
  onPrev,
  onNext,
  onWatch,
  onOpen,
  onQuickDownload,
  onOpenReleases,
  onSwapTorrent,
}: HeroCarouselProps) {
  const hero = slides[activeIndex % Math.max(1, slides.length)];
  if (!hero) return null;

  const isMultiSeason = (hero.seasonsCount || 1) > 1;

  return (
    <section className="relative overflow-hidden rounded-2xl border border-white/[0.08] bg-zinc-950 shadow-[0_24px_60px_-24px_rgba(0,0,0,0.9)]">
      <div className="relative min-h-[340px] sm:min-h-[370px] lg:min-h-[400px] w-full">
        <img
          key={hero.backdrop}
          src={hero.backdrop}
          alt={hero.title}
          className="absolute inset-0 h-full w-full object-cover object-center transition-all duration-700"
        />
        <div className="absolute inset-0 bg-gradient-to-r from-[#08080b] via-[#08080b]/75 to-transparent" />
        <div className="absolute inset-0 bg-gradient-to-t from-[#08080b] via-[#08080b]/25 to-[#08080b]/30" />

        <div className="relative z-10 flex items-center justify-end px-6 pt-5 sm:px-8">
          {slides.length > 1 && (
            <div className="flex items-center gap-1.5">
              <button
                onClick={onPrev}
                aria-label="Previous showcase"
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/12 bg-black/60 text-zinc-300 backdrop-blur-md transition-colors hover:border-white/25 hover:bg-white/15 hover:text-white"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <span className="flex h-8 min-w-[48px] items-center justify-center rounded-lg border border-white/10 bg-black/60 px-2 font-mono text-[11px] text-zinc-300 backdrop-blur-md">
                {(activeIndex % slides.length) + 1} / {slides.length}
              </span>
              <button
                onClick={onNext}
                aria-label="Next showcase"
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/12 bg-black/60 text-zinc-300 backdrop-blur-md transition-colors hover:border-white/25 hover:bg-white/15 hover:text-white"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          )}
        </div>

        <div className="relative z-10 flex flex-col justify-end px-6 pb-7 pt-16 sm:px-8 sm:pt-20 lg:max-w-2xl">
          <div className="mb-3 flex flex-wrap items-center gap-2 text-xs text-zinc-300">
            <span className="rounded-md border border-white/15 bg-white/10 px-2 py-0.5 text-[10px] font-bold tracking-wider text-white">
              {formatHeroBadge(hero.format)}
            </span>
            <span>{hero.year}</span>
            {hero.episodesCount && (
              <>
                <span className="text-zinc-600">•</span>
                <span>{hero.episodesCount} Episodes</span>
              </>
            )}
            <span className="text-zinc-600">•</span>
            <span className="inline-flex items-center gap-1 text-zinc-200">
              <Clock className="h-3 w-3 text-zinc-400" />
              {hero.runtimeMin} min
            </span>
            <span className="text-zinc-600">•</span>
            <span className="inline-flex items-center gap-1 font-semibold text-white">
              <Star className="h-3 w-3 fill-white text-white" />
              {hero.rating.toFixed(1)}
            </span>
          </div>

          <h1 className="font-display text-2xl font-bold tracking-tight text-white sm:text-4xl">
            {hero.title}
          </h1>

          <p className="mt-2.5 line-clamp-2 text-sm leading-relaxed text-zinc-300/90 sm:line-clamp-3">
            {hero.overview}
          </p>

          <div className="mt-5 flex flex-wrap items-center gap-2.5">
            {hero.libraryStatus === 'ready' ? (
              <button
                onClick={() => onWatch(hero, hero.resumeEpisode, hero.resumeSeason)}
                className="bg-accent text-accent-fg inline-flex h-10 items-center gap-2 rounded-xl px-5 text-sm font-semibold shadow-lg transition-all active:scale-[0.98]"
              >
                <Play className="h-4 w-4 fill-current" />
                {formatResumeCta(hero, isMultiSeason)}
              </button>
            ) : hero.libraryStatus === 'downloading' ? (
              <>
                <button
                  onClick={() => onOpen(hero)}
                  className="bg-accent text-accent-fg inline-flex h-10 items-center gap-2 rounded-xl px-5 text-sm font-semibold shadow-lg transition-all"
                >
                  <Download className="h-4 w-4" />
                  Downloading {clampDownloadPct(hero.downloadProgress)}%
                </button>
                {isAdmin && (
                  <button
                    onClick={() => onSwapTorrent(hero)}
                    className="glass-pill inline-flex h-10 items-center gap-2 rounded-xl px-4 text-sm font-medium text-zinc-100"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    Swap Torrent
                  </button>
                )}
              </>
            ) : (
              <>
                <button
                  onClick={() => onQuickDownload(hero)}
                  className="bg-accent text-accent-fg inline-flex h-10 items-center gap-2 rounded-xl px-5 text-sm font-semibold shadow-lg transition-all active:scale-[0.98]"
                >
                  <Download className="h-4 w-4" />
                  {canDirectDownload ? 'Download 1080p' : 'Request Download'}
                </button>
                {isAdmin && (
                  <button
                    onClick={() => onOpenReleases(hero)}
                    className="glass-pill inline-flex h-10 items-center gap-2 rounded-xl px-4 text-sm font-medium text-zinc-100"
                  >
                    <SlidersHorizontal className="h-3.5 w-3.5" />
                    Pick Release
                  </button>
                )}
              </>
            )}

            <button
              onClick={() => onOpen(hero)}
              className="glass-pill inline-flex h-10 items-center gap-2 rounded-xl px-4 text-sm font-medium text-zinc-200"
            >
              <Info className="h-4 w-4 text-zinc-400" />
              Details
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
