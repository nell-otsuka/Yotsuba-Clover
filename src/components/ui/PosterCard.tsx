import { Bookmark, Download, Film, HardDrive, Tv2 } from 'lucide-react';
import { useFeatures } from '../../hooks/useFeatures';
import type { MediaItem } from '../../types';
import { summarizeDownloads } from '../../utils/downloads';
import { formatReleaseDate, isMovieFormat } from '../../utils/format';
import { isInLibrary, isUnreleasedTitle } from '../../utils/mediaFilters';
import { canWatch } from '../../utils/watchAction';
import { resumePercent } from '../../utils/watchProgress';
import { CARD_BUTTON_CLASS, CardCover } from './CardCover';
import { useContextMenuTrigger } from './contextMenuTrigger';
import { DownloadBadge } from './DownloadBadge';
import { useMediaMenu } from './MediaMenuContext';
import { RatingLabel } from './RatingLabel';
import { CardWatchButton } from './WatchButton';

interface PosterCardProps {
  item: MediaItem;
  /** In place of the year, like how it belongs to another title. */
  note?: string;
  /** Where titles of the library stand between others. Among themselves, installed is normal. */
  marksInstalled?: boolean;
  onOpen: (item: MediaItem) => void;
  onWatch?: (item: MediaItem) => void;
  /** Opens Pick Release. */
  onDownload?: (item: MediaItem) => void;
  onToggleInCatalog?: (item: MediaItem) => void;
}

interface PosterCardActionsProps {
  item: MediaItem;
  isReady: boolean;
  isUnreleased: boolean;
  download: ReturnType<typeof summarizeDownloads>;
  canDownloadItem: boolean;
  onWatch?: (item: MediaItem) => void;
  onDownload?: (item: MediaItem) => void;
  onToggleInCatalog?: (item: MediaItem) => void;
}

function PosterCardActions({
  item,
  isReady,
  isUnreleased,
  download,
  canDownloadItem,
  onWatch,
  onDownload,
  onToggleInCatalog,
}: PosterCardActionsProps) {
  if (onWatch && canWatch(item)) {
    return <CardWatchButton item={item} onWatch={onWatch} />;
  }
  if (isReady) return null;
  const showPick = (!download || download.needsAttention) && !isUnreleased && onDownload && canDownloadItem;
  return (
    <>
      {showPick && (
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
  );
}

function PosterCardStatusBadge({
  item,
  isReady,
  marksInstalled,
  hasDownload,
}: {
  item: MediaItem;
  isReady: boolean;
  marksInstalled: boolean;
  hasDownload: boolean;
}) {
  if (hasDownload || !(isReady ? marksInstalled : isInLibrary(item))) return null;
  const label = isReady ? 'Installed' : marksInstalled ? 'In Library' : 'Not Installed';
  return (
    <span
      role="img"
      aria-label={label}
      title={label}
      className="absolute left-2 top-2 rounded-md bg-black/80 p-1.5 text-white"
    >
      {isReady ? (
        <HardDrive className="h-3 w-3" />
      ) : (
        <Bookmark className="h-3 w-3 fill-current" />
      )}
    </span>
  );
}

export function PosterCard({
  item,
  note,
  marksInstalled = false,
  onOpen,
  onWatch,
  onDownload,
  onToggleInCatalog,
}: PosterCardProps) {
  const { canDownload } = useFeatures();
  const mediaMenu = useMediaMenu();
  const contextHandlers = useContextMenuTrigger(
    () =>
      mediaMenu?.getTitleActions(item, {
        onOpen,
        onWatch,
        onDownload,
        onToggleInCatalog,
        allowToggleInCatalog: Boolean(onToggleInCatalog) || item.inWatchlist,
      }) ?? null
  );
  const isReady = item.libraryStatus === 'ready';
  const isUnreleased = isUnreleasedTitle(item);
  const download = summarizeDownloads(item.downloads);
  const isMovie = isMovieFormat(item.format);
  const dateLabel = isUnreleased ? formatReleaseDate(item.releaseDate, item.year) : item.year;
  const formatTag = isMovie ? 'MOVIE' : 'SERIES';

  return (
    <div {...contextHandlers} className="context-menu-target group relative flex flex-col">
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
          <PosterCardActions
            item={item}
            isReady={isReady}
            isUnreleased={isUnreleased}
            download={download}
            canDownloadItem={canDownload(item.format)}
            onWatch={onWatch}
            onDownload={onDownload}
            onToggleInCatalog={onToggleInCatalog}
          />
        }
      >
        <DownloadBadge download={download} />
        <PosterCardStatusBadge
          item={item}
          isReady={isReady}
          marksInstalled={marksInstalled}
          hasDownload={Boolean(download)}
        />
      </CardCover>

      {/* Metadata footer */}
      <div className="pointer-events-none @container relative z-10 mt-2.5 flex flex-col gap-1 px-0.5">
        <h3 className="truncate text-[13px] font-medium text-zinc-100 transition-colors group-hover:text-white">
          {item.title}
        </h3>
        <div className="flex items-center gap-1 text-[11px] text-zinc-500 @[160px]:gap-1.5">
          <span className="inline-flex shrink-0 items-center gap-0.5 rounded bg-white/[0.06] px-1 py-0.5 text-[10px] @[160px]:px-1.5 font-medium text-zinc-300">
            {isMovie ? <Film className="h-2.5 w-2.5" /> : <Tv2 className="h-2.5 w-2.5" />}
            {formatTag}
          </span>
          <span className="min-w-0 flex-1 truncate leading-4">
            {note ?? dateLabel}
          </span>
          {item.rating > 0 && (
            <RatingLabel rating={item.rating} votes={item.ratingVotes} className="text-zinc-300" />
          )}
        </div>
      </div>
    </div>
  );
}
