import { Bookmark, Download, Film, HardDrive, Tv2 } from 'lucide-react';
import { useFeatures } from '../../hooks/useFeatures';
import { MediaItem } from '../../types';
import { summarizeDownloads } from '../../utils/downloads';
import { formatReleaseDate, formatSeriesLength, isMovieFormat } from '../../utils/format';
import { isInLibrary, isUnreleasedTitle } from '../../utils/mediaFilters';
import { canWatch } from '../../utils/watchAction';
import { resumePercent } from '../../utils/watchProgress';
import { CARD_BUTTON_CLASS, CardCover } from './CardCover';
import { DownloadBadge } from './DownloadBadge';
import { RatingLabel } from './RatingLabel';
import { CardWatchButton } from './WatchButton';

interface PosterCardProps {
  item: MediaItem;
  showFullDate?: boolean;
  /** Also marks what is only saved, where titles of the library stand between others. */
  marksSaved?: boolean;
  onOpen: (item: MediaItem) => void;
  onWatch?: (item: MediaItem) => void;
  /** Opens Pick Release. */
  onDownload?: (item: MediaItem) => void;
  onToggleInCatalog?: (item: MediaItem) => void;
}

export function PosterCard({
  item,
  showFullDate = false,
  marksSaved = false,
  onOpen,
  onWatch,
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
  const formatTag = isMovie ? 'MOVIE' : 'SERIES';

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
          onWatch && canWatch(item) ? (
            <CardWatchButton item={item} onWatch={onWatch} />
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
                  title={item.inWatchlist ? 'Remove from Library' : 'Add to Library'}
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
        <DownloadBadge download={download} />
        {!download && (isReady || (marksSaved && isInLibrary(item))) && (
          <span
            role="img"
            aria-label={isReady ? 'Installed' : 'In Library'}
            title={isReady ? 'Installed' : 'In Library'}
            className="absolute left-2 top-2 rounded-md bg-black/80 p-1.5 text-white"
          >
            {isReady ? (
              <HardDrive className="h-3 w-3" />
            ) : (
              <Bookmark className="h-3 w-3 fill-current" />
            )}
          </span>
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
              <Film className="hidden h-2.5 w-2.5 @[180px]:block" />
            ) : (
              <Tv2 className="hidden h-2.5 w-2.5 @[180px]:block" />
            )}
            {formatTag}
          </span>
          {/* One line high, so what does not fit on a narrow card wraps out of sight */}
          <span className="flex h-4 min-w-0 flex-1 flex-wrap items-center gap-x-2.5 overflow-hidden whitespace-nowrap leading-4">
            {dateLabel && <span>{dateLabel}</span>}
            {seriesLength && <span className="hidden text-zinc-400 sm:inline">{seriesLength}</span>}
          </span>
          {item.rating > 0 && (
            <RatingLabel rating={item.rating} votes={item.ratingVotes} className="text-zinc-300" />
          )}
        </div>
      </div>
    </div>
  );
}
