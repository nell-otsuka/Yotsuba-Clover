import {
  Bookmark,
  Download,
  ExternalLink,
  Trash2,
  Image as ImageIcon,
  Loader2,
  Play,
  RotateCcw,
  Square,
  Subtitles,
} from 'lucide-react';
import { ActionMenu, MenuAction } from '../../components/ui/ActionMenu';
import { useFeatures } from '../../hooks/useFeatures';
import { MediaItem } from '../../types';
import { isRunning, summarizeDownloads } from '../../utils/downloads';
import { formatResumeCta, isMovieFormat } from '../../utils/format';
import { isUnreleasedTitle } from '../../utils/mediaFilters';

interface DetailActionBarProps {
  item: MediaItem;
  isMultiSeason: boolean;
  hasPlayableMedia: boolean;
  isAdmin: boolean;
  hasExternalPlayers: boolean;
  /** Whether everything installed was seen, so watching it means watching it again. */
  isSeen: boolean;
  /** Missing when nothing was seen yet. */
  onRewatch?: () => void;
  onStopRewatch: () => void;
  onWatchNow: (item: MediaItem, epNumber?: number, seasonNumber?: number) => void;
  onPlayMpv: (item: MediaItem, epNumber?: number, seasonNumber?: number) => void;
  onOpenReleases: (item: MediaItem) => void;
  onOpenArtwork?: (item: MediaItem) => void;
  onDeleteTitle: (item: MediaItem) => void;
  onFetchSubtitles: (item: MediaItem) => void;
  onToggleInCatalog: (item: MediaItem) => void;
}

export function DetailActionBar({
  item,
  isMultiSeason,
  hasPlayableMedia,
  isAdmin,
  hasExternalPlayers,
  isSeen,
  onRewatch,
  onStopRewatch,
  onWatchNow,
  onPlayMpv,
  onOpenReleases,
  onOpenArtwork,
  onDeleteTitle,
  onFetchSubtitles,
  onToggleInCatalog,
}: DetailActionBarProps) {
  const features = useFeatures();
  const canDownload = isAdmin && features.canDownload(item.format);
  const isFinalizing = Boolean(item.downloads?.some((d) => d.step === 'importing'));
  const isReplacing = Boolean(item.downloads?.some((d) => d.replacing && isRunning(d)));

  if (item.libraryStatus === 'ready') {
    const readyActions: MenuAction[] = [];
    if (hasExternalPlayers) {
      readyActions.push({
        label: 'Open in MPV',
        icon: ExternalLink,
        onSelect: () => onPlayMpv(item, item.resumeEpisode, item.resumeSeason),
      });
    }
    if (item.rewatch) {
      readyActions.push({ label: 'Stop Rewatch', icon: Square, onSelect: onStopRewatch });
    } else if (onRewatch && !isSeen) {
      readyActions.push({ label: 'Rewatch', icon: RotateCcw, onSelect: onRewatch });
    }
    if (isAdmin) {
      if (onOpenArtwork && item.jellyfinId) {
        readyActions.push({
          label: 'Change Artwork',
          icon: ImageIcon,
          onSelect: () => onOpenArtwork(item),
        });
      }
      readyActions.push({
        label: 'Manage Subtitles',
        icon: Subtitles,
        onSelect: () => onFetchSubtitles(item),
      });
      if (features.canDelete(item.format)) {
        readyActions.push({
          label: `Delete Files${item.sizeGB ? ` (${item.sizeGB.toFixed(1)} GB)` : ''}`,
          icon: Trash2,
          isDangerous: true,
          onSelect: () => onDeleteTitle(item),
        });
      }
    }

    return (
      <div className="relative z-20 col-span-2 flex flex-wrap items-center gap-2.5">
        {hasPlayableMedia ? (
          <button
            onClick={() =>
              isSeen && onRewatch
                ? onRewatch()
                : onWatchNow(item, item.resumeEpisode, item.resumeSeason)
            }
            className="bg-accent text-accent-fg inline-flex h-11 items-center gap-2 rounded-xl px-6 text-sm font-semibold max-sm:min-w-0 max-sm:flex-1 max-sm:justify-center max-sm:px-4 shadow-lg transition-colors"
          >
            {isSeen ? (
              <RotateCcw className="h-4 w-4 shrink-0" />
            ) : (
              <Play className="h-4 w-4 shrink-0 fill-current" />
            )}
            <span className="truncate">
              {isSeen ? 'Rewatch' : formatResumeCta(item, isMultiSeason)}
            </span>
          </button>
        ) : (
          <div className="inline-flex h-11 items-center gap-2 rounded-xl border border-white/10 bg-white/[0.05] px-5 max-sm:min-w-0 max-sm:flex-1 max-sm:justify-center text-sm font-medium text-zinc-200">
            <Loader2 className="h-4 w-4 animate-spin text-zinc-400" />
            {isReplacing
              ? 'Replacing release...'
              : isFinalizing
                ? 'Adding to library...'
                : 'Loading episodes...'}
          </div>
        )}

        {canDownload && (
          <button
            onClick={() => onOpenReleases(item)}
            aria-label={isReplacing ? 'Replacing release' : 'Pick Release'}
            className="glass-pill inline-flex h-11 shrink-0 items-center gap-2 max-sm:w-11 max-sm:justify-center max-sm:px-0 rounded-xl px-4 text-xs font-medium text-zinc-200 transition-colors hover:text-white"
          >
            {isReplacing ? (
              <Loader2 className="h-3.5 w-3.5 max-sm:h-4 max-sm:w-4 animate-spin text-zinc-400" />
            ) : (
              <Download className="h-3.5 w-3.5 max-sm:h-4 max-sm:w-4 text-zinc-400" />
            )}
            <span className="max-sm:hidden">{isReplacing ? 'Replacing...' : 'Pick Release'}</span>
          </button>
        )}

        <ActionMenu ariaLabel="More actions" actions={readyActions} size="md" />
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <div className="col-span-2 inline-flex h-10 w-fit items-center rounded-xl border border-white/10 bg-white/[0.03] px-4 text-xs font-medium text-zinc-400">
        Not Installed
      </div>
    );
  }

  const download = summarizeDownloads(item.downloads);
  if (isMovieFormat(item.format) && download && !download.needsAttention) return null;

  const canPick = canDownload && !isUnreleasedTitle(item);
  const savedActions: MenuAction[] =
    onOpenArtwork && item.inWatchlist && item.tmdbId > 0
      ? [{ label: 'Change Artwork', icon: ImageIcon, onSelect: () => onOpenArtwork(item) }]
      : [];

  return (
    <div className="relative z-20 col-span-2 flex flex-wrap items-center gap-2.5">
      {canPick && (
        <button
          onClick={() => onOpenReleases(item)}
          className="bg-accent text-accent-fg inline-flex h-11 items-center gap-2 rounded-xl px-5 text-sm font-semibold max-sm:min-w-0 max-sm:flex-1 max-sm:justify-center shadow-lg transition-colors"
        >
          <Download className="h-4 w-4" />
          Pick Release
        </button>
      )}
      <button
        onClick={() => onToggleInCatalog(item)}
        aria-label={item.inWatchlist ? 'In Library' : 'Add to Library'}
        className={
          !canPick
            ? `inline-flex h-11 items-center gap-2 rounded-xl border px-5 transition-colors max-sm:min-w-0 max-sm:flex-1 max-sm:justify-center ${
                item.inWatchlist
                  ? 'border-white/25 bg-white/15 text-sm font-semibold text-white shadow-lg backdrop-blur-md hover:bg-white/20'
                  : 'bg-accent text-accent-fg border-transparent text-sm font-semibold shadow-lg'
              }`
            : `inline-flex h-11 items-center shrink-0 gap-2 rounded-xl border max-sm:w-11 max-sm:justify-center max-sm:px-0 px-4 text-xs font-medium backdrop-blur-md transition-colors ${
                item.inWatchlist
                  ? 'border-white/25 bg-white/15 text-white'
                  : 'border-white/[0.09] bg-white/[0.05] text-zinc-300 hover:border-white/[0.18] hover:bg-white/10'
              }`
        }
      >
        <Bookmark
          className={`${canPick ? 'h-3.5 w-3.5 max-sm:h-4 max-sm:w-4' : 'h-4 w-4'} ${item.inWatchlist ? 'fill-current' : ''}`}
        />
        <span className={canPick ? 'max-sm:hidden' : ''}>
          {item.inWatchlist ? 'In Library' : 'Add to Library'}
        </span>
      </button>
      <ActionMenu ariaLabel="More actions" actions={savedActions} size="md" />
    </div>
  );
}
