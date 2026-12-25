import { AlertTriangle, Bookmark, Download, Tv2, Film } from 'lucide-react';
import { useFeatures } from '../../hooks/useFeatures';
import { MediaItem } from '../../types';
import { summarizeDownloads } from '../../utils/downloads';
import { formatReleaseDate, formatSeriesLength, isMovieFormat } from '../../utils/format';
import { isUnreleasedTitle } from '../../utils/mediaFilters';
import { resumePercent } from '../../utils/watchProgress';
import { CARD_BUTTON_CLASS, CardCover, PlayIcon } from './CardCover';
import { RatingLabel } from './RatingLabel';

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
  const { canDownload } = useFeatures();
  const isReady = item.libraryStatus === 'ready';
  const isUnreleased = isUnreleasedTitle(item);
  const download = summarizeDownloads(item.downloads);
  const isMovie = isMovieFormat(item.format);
  const dateLabel = showFullDate ? formatReleaseDate(item.releaseDate, item.year) : item.year;

  const seriesLength = formatSeriesLength(item);
  const formatTag = isMovie ? 'MOVIE' : item.format === 'anime-series' ? 'TV' : 'SERIES';

  return (
    <div className="group relative flex flex-col">
      <button
        type="button"
        onClick={() => onOpen(item)}
        aria-label={`Open ${item.title}`}
        className="absolute inset-0 z-0 rounded-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-white/40"
      />
      <CardCover
        src={item.poster}
        className="aspect-[2/3]"
        progressPct={isReady ? resumePercent(item) : 0}
        actions={
          isReady && onQuickPlay ? (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onQuickPlay(item);
              }}
              aria-label="Watch Now"
              title="Watch Now"
              className={`bg-accent text-accent-fg ${CARD_BUTTON_CLASS}`}
            >
              <PlayIcon />
            </button>
          ) : !isReady ? (
            <>
              {(!download || download.needsAttention) &&
                !isUnreleased &&
                onDownload &&
                canDownload(item.format) && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDownload(item);
                    }}
                    aria-label="Pick Release"
                    title="Pick Release"
                    className={`bg-accent text-accent-fg ${CARD_BUTTON_CLASS}`}
                  >
                    <Download className="h-5 w-5" />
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
                  className={`border backdrop-blur-md ${CARD_BUTTON_CLASS} ${
                    item.inWatchlist
                      ? 'border-white/35 bg-white/20 text-white hover:bg-white/30'
                      : 'border-white/20 bg-black/70 text-zinc-100 hover:border-white/35 hover:bg-black/85'
                  }`}
                >
                  <Bookmark className={`h-5 w-5 ${item.inWatchlist ? 'fill-current' : ''}`} />
                </button>
              )}
            </>
          ) : null
        }
      >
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
      </CardCover>

      {/* Metadata footer */}
      <div className="pointer-events-none @container relative z-10 mt-2.5 flex flex-col gap-1 px-0.5">
        <h3 className="truncate text-[13px] font-medium text-zinc-100 transition-colors group-hover:text-white">
          {item.title}
        </h3>
        <div className="flex items-center gap-1 text-[11px] text-zinc-500 @[160px]:gap-1.5">
          <span className="inline-flex shrink-0 items-center gap-0.5 rounded bg-white/[0.06] px-1 py-0.5 text-[10px] @[160px]:px-1.5 font-medium text-zinc-300">
            {isMovie ? (
              <Film className="hidden h-2.5 w-2.5 @[160px]:block" />
            ) : (
              <Tv2 className="hidden h-2.5 w-2.5 @[160px]:block" />
            )}
            {formatTag}
          </span>
          {/* One line high, so what does not fit on a narrow card wraps out of sight */}
          <span className="flex h-4 min-w-0 flex-1 flex-wrap items-center gap-x-1.5 overflow-hidden whitespace-nowrap leading-4">
            {dateLabel && <span>{dateLabel}</span>}
            {seriesLength && (
              <span className="hidden items-center gap-1.5 sm:inline-flex">
                <span>·</span>
                <span>{seriesLength}</span>
              </span>
            )}
          </span>
          {item.rating > 0 && (
            <RatingLabel rating={item.rating} votes={item.ratingVotes} className="text-zinc-300" />
          )}
        </div>
      </div>
    </div>
  );
}
