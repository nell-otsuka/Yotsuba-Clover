import { AlertTriangle, Bookmark, Play, Download, Star, Tv2, Film } from 'lucide-react';
import { MediaItem } from '../../types';
import { summarizeDownloads } from '../../utils/downloads';
import { formatReleaseDate, isMovieFormat } from '../../utils/format';
import { isUnreleasedTitle } from '../../utils/mediaFilters';
import { MediaImage } from './MediaImage';

interface PosterCardProps {
  item: MediaItem;
  showFullDate?: boolean;
  onOpen: (item: MediaItem) => void;
  onQuickPlay?: (item: MediaItem) => void;
  /** Opens Pick Release. */
  onDownload?: (item: MediaItem) => void;
  onToggleInCatalog?: (item: MediaItem) => void;
}

export function PosterCard({
  item,
  showFullDate = false,
  onOpen,
  onQuickPlay,
  onDownload,
  onToggleInCatalog,
}: PosterCardProps) {
  const isReady = item.libraryStatus === 'ready';
  const isUnreleased = isUnreleasedTitle(item);
  const download = summarizeDownloads(item.downloads);
  const isMovie = isMovieFormat(item.format);
  const dateLabel = showFullDate ? formatReleaseDate(item.releaseDate, item.year) : item.year;

  const formatTag = isMovie ? 'MOVIE' : item.format === 'anime-series' ? 'TV' : 'SERIES';

  return (
    <div className="group relative flex flex-col">
      <button
        type="button"
        onClick={() => onOpen(item)}
        aria-label={`Open ${item.title}`}
        className="absolute inset-0 z-0 rounded-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-white/40"
      />
      <div className="pointer-events-none relative z-10 aspect-[2/3] w-full overflow-hidden rounded-xl border border-white/[0.08] bg-zinc-900/90 transition-[border-color,box-shadow] duration-300 group-hover:border-white/25 group-hover:shadow-[0_14px_38px_-12px_rgba(0,0,0,0.85)]">
        <MediaImage
          src={item.poster}
          loading="lazy"
          imgClassName="h-full w-full object-cover transition-[transform,opacity] duration-500 ease-out group-hover:scale-[1.04]"
        />

        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-black/85 via-black/30 to-transparent" />

        {download && (
          <div className="absolute left-2 top-2">
            <span className="flex items-center gap-1 rounded-md border border-white/20 bg-black/80 px-1.5 py-0.5 text-[10px] font-semibold text-white backdrop-blur-md">
              {download.needsAttention ? (
                <AlertTriangle className="h-2.5 w-2.5 text-amber-400" />
              ) : (
                <span className="bg-accent h-1.5 w-1.5 animate-pulse rounded-full" />
              )}
              {download.label}
            </span>
          </div>
        )}

        {/* Center Hover Action */}
        <div className="pointer-events-none absolute inset-0 hidden items-center justify-center gap-2.5 bg-black/35 opacity-0 transition-opacity duration-200 group-has-[:focus-visible]:opacity-100 [@media(hover:hover)]:flex [@media(hover:hover)]:group-hover:opacity-100">
          {isReady && onQuickPlay ? (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onQuickPlay(item);
              }}
              aria-label="Watch Now"
              title="Watch Now"
              className="pointer-events-auto bg-accent text-accent-fg flex h-12 w-12 items-center justify-center rounded-full shadow-xl transition-transform duration-200 hover:scale-110 focus:outline-none focus-visible:ring-2 focus-visible:ring-white/70 focus-visible:ring-offset-2 focus-visible:ring-offset-black"
            >
              <Play className="ml-0.5 h-5 w-5 fill-current" />
            </button>
          ) : !isReady ? (
            <>
              {(!download || download.needsAttention) && !isUnreleased && onDownload && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onDownload(item);
                  }}
                  aria-label="Pick Release"
                  title="Pick Release"
                  className="pointer-events-auto bg-accent text-accent-fg flex h-11 w-11 items-center justify-center rounded-full shadow-xl transition-transform duration-200 hover:scale-110 focus:outline-none focus-visible:ring-2 focus-visible:ring-white/70 focus-visible:ring-offset-2 focus-visible:ring-offset-black"
                >
                  <Download className="h-[18px] w-[18px]" />
                </button>
              )}
              {onToggleInCatalog && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onToggleInCatalog(item);
                  }}
                  aria-label={item.inWatchlist ? 'Remove from Library' : 'Add to Library'}
                  title={item.inWatchlist ? 'In Library' : 'Add to Library'}
                  className={`pointer-events-auto flex h-11 w-11 items-center justify-center rounded-full border shadow-xl backdrop-blur-md transition-[transform,background-color,border-color] duration-200 hover:scale-110 focus:outline-none focus-visible:ring-2 focus-visible:ring-white/70 focus-visible:ring-offset-2 focus-visible:ring-offset-black ${
                    item.inWatchlist
                      ? 'border-white/35 bg-white/20 text-white hover:bg-white/30'
                      : 'border-white/20 bg-black/70 text-zinc-100 hover:border-white/35 hover:bg-black/85'
                  }`}
                >
                  <Bookmark
                    className={`h-[18px] w-[18px] ${item.inWatchlist ? 'fill-current' : ''}`}
                  />
                </button>
              )}
            </>
          ) : null}
        </div>

        {/* Resume Strip */}
        {isReady && item.resumeMinutes && (
          <div className="absolute inset-x-0 bottom-0 h-1 bg-white/15">
            <div
              className="bg-accent h-full"
              style={{
                width: `${Math.min(
                  95,
                  Math.round((item.resumeMinutes / Math.max(1, item.runtimeMin)) * 100)
                )}%`,
              }}
            />
          </div>
        )}
      </div>

      {/* Metadata footer */}
      <div className="pointer-events-none @container relative z-10 mt-2.5 flex flex-col gap-1 px-0.5">
        <h3 className="truncate text-[13px] font-medium text-zinc-100 transition-colors group-hover:text-white">
          {item.title}
        </h3>
        <div className="flex items-center gap-1 text-[11px] text-zinc-500 @[168px]:gap-1.5">
          <span className="inline-flex shrink-0 items-center gap-0.5 rounded bg-white/[0.06] px-1 py-0.5 text-[10px] @[168px]:px-1.5 font-medium text-zinc-300">
            {isMovie ? <Film className="hidden h-2.5 w-2.5 @[168px]:block" /> : <Tv2 className="hidden h-2.5 w-2.5 @[168px]:block" />}
            {formatTag}
          </span>
          {/* One line high, so what does not fit on a narrow card wraps out of sight */}
          <span className="flex h-4 min-w-0 flex-1 flex-wrap items-center gap-x-1.5 overflow-hidden whitespace-nowrap leading-4">
            {dateLabel && <span>{dateLabel}</span>}
            {Boolean(item.episodesCount) && (
              <span className="hidden items-center gap-1.5 sm:inline-flex">
                <span>·</span>
                <span>{item.episodesCount} ep</span>
              </span>
            )}
          </span>
          {item.rating > 0 && (
            <span className="inline-flex shrink-0 items-center gap-0.5 text-zinc-300">
              <Star className="h-2.5 w-2.5 fill-zinc-300 text-zinc-300" />
              {item.rating.toFixed(1)}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
