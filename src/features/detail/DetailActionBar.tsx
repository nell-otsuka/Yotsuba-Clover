import {
  Bookmark,
  Download,
  ExternalLink,
  Trash2,
  Image as ImageIcon,
  LibraryBig,
  Loader2,
  RotateCcw,
  Square,
  Subtitles,
} from 'lucide-react';
import { MARK_NOT_WATCHED, MARK_WATCHED } from '../../components/media/markActions';
import { ActionMenu, MenuAction } from '../../components/ui/ActionMenu';
import { PRIMARY_BUTTON_CLASS, SECONDARY_BUTTON_CLASS } from '../../components/ui/buttonClasses';
import { WatchButton } from '../../components/ui/WatchButton';
import { useFeatures } from '../../hooks/useFeatures';
import type { MediaItem } from '../../types';
import { formatGB, isRunning, nameSeason, summarizeDownloads } from '../../utils/downloads';
import { isMovieFormat } from '../../utils/format';
import { isUnreleasedTitle } from '../../utils/mediaFilters';
import { SeasonGroup, sumSize } from '../../utils/seasons';
import { findWaiting, isSeen } from '../../utils/watchAction';

interface DetailActionBarProps {
  item: MediaItem;
  /** The menu waits until every action is known. */
  isLoading?: boolean;
  /** For one season, without what belongs to the whole title. */
  isSeason?: boolean;
  hasPlayableMedia: boolean;
  isAdmin: boolean;
  hasExternalPlayers: boolean;
  /** Missing when nothing was seen yet. */
  onRewatch?: () => void;
  onStopRewatch: () => void;
  onWatch: (item: MediaItem) => void;
  onPlayMpv: (item: MediaItem) => void;
  onOpenReleases: (item: MediaItem) => void;
  onOpenArtwork?: (item: MediaItem) => void;
  onEditCollections?: (item: MediaItem) => void;
  onDeleteTitle: (item: MediaItem) => void;
  onFetchSubtitles: (item: MediaItem) => void;
  onToggleInCatalog: (item: MediaItem) => void;
  /** What can be marked by hand, missing when there is nothing left to mark that way. */
  onMarkWatched?: () => void;
  onMarkNotWatched?: () => void;
  /** Seasons that can be deleted on their own. */
  deletableSeasons?: SeasonGroup[];
  onDeleteSeason?: (season: number) => void;
}

const describeSize = (sizeGB?: number) => (sizeGB ? ` (${formatGB(sizeGB)})` : '');

export function DetailActionBar({
  item,
  isLoading,
  isSeason,
  hasPlayableMedia,
  isAdmin,
  hasExternalPlayers,
  onRewatch,
  onStopRewatch,
  onWatch,
  onPlayMpv,
  onOpenReleases,
  onOpenArtwork,
  onEditCollections,
  onDeleteTitle,
  onFetchSubtitles,
  onToggleInCatalog,
  onMarkWatched,
  onMarkNotWatched,
  deletableSeasons = [],
  onDeleteSeason,
}: DetailActionBarProps) {
  const features = useFeatures();
  const canDownload = isAdmin && features.canDownload(item.format);
  const isFinalizing = Boolean(item.downloads?.some((d) => d.step === 'importing'));
  const isReplacing = Boolean(item.downloads?.some((d) => d.replacing && isRunning(d)));

  if (isSeason && !hasPlayableMedia) {
    const isUpcoming = item.releaseStatus === 'Upcoming';
    // A running download shows its own card below
    if (item.downloads?.some(isRunning)) return null;
    return (
      <div className="relative z-20 col-span-2 flex flex-wrap items-center gap-2.5">
        {canDownload && !isUpcoming ? (
          <button
            onClick={() => onOpenReleases(item)}
            className={`${PRIMARY_BUTTON_CLASS} max-sm:flex-1`}
          >
            <Download className="h-4 w-4" />
            Pick Release
          </button>
        ) : (
          <p className="text-sm font-medium text-zinc-400">
            {isUpcoming ? 'Not Released' : 'Not Installed'}
          </p>
        )}
      </div>
    );
  }

  if (item.libraryStatus === 'ready') {
    const isWaiting = Boolean(findWaiting(item));
    // The episodes are here, and none of them is installed anymore
    const isEmpty = Boolean(item.episodes?.length) && !isReplacing && !isFinalizing;
    const readyActions: MenuAction[] = [];
    if (hasExternalPlayers) {
      readyActions.push({
        label: 'Open in MPV',
        icon: ExternalLink,
        onSelect: () => onPlayMpv(item),
      });
    }
    if (item.rewatch) {
      readyActions.push({ label: 'Stop Rewatch', icon: Square, onSelect: onStopRewatch });
    } else if (onRewatch && (isWaiting || !isSeen(item))) {
      readyActions.push({ label: 'Rewatch', icon: RotateCcw, onSelect: onRewatch });
    }
    if (onMarkWatched) readyActions.push({ ...MARK_WATCHED, onSelect: onMarkWatched });
    if (onMarkNotWatched) readyActions.push({ ...MARK_NOT_WATCHED, onSelect: onMarkNotWatched });
    if (isAdmin) {
      if (!isSeason && onOpenArtwork && item.jellyfinId) {
        readyActions.push({
          label: 'Change Artwork',
          icon: ImageIcon,
          onSelect: () => onOpenArtwork(item),
        });
      }
      if (!isSeason && onEditCollections) {
        readyActions.push({
          label: 'Edit Collections',
          icon: LibraryBig,
          onSelect: () => onEditCollections(item),
        });
      }
      readyActions.push({
        label: 'Manage Subtitles',
        icon: Subtitles,
        onSelect: () => onFetchSubtitles(item),
      });
      if (features.canDelete(item.format)) {
        for (const { seasonNum, episodes } of deletableSeasons) {
          readyActions.push({
            label: `Delete ${nameSeason(item, seasonNum)}${describeSize(sumSize(episodes))}`,
            icon: Trash2,
            isDangerous: true,
            onSelect: () => onDeleteSeason?.(seasonNum),
          });
        }
      }
      if (!isSeason && features.canDelete(item.format)) {
        readyActions.push({
          label: `Delete Files${describeSize(item.sizeGB)}`,
          icon: Trash2,
          isDangerous: true,
          onSelect: () => onDeleteTitle(item),
        });
      }
    }

    return (
      <div className="relative z-20 col-span-2 flex flex-wrap items-center gap-2.5">
        {hasPlayableMedia ? (
          <WatchButton item={item} onWatch={onWatch} />
        ) : (
          <div className="inline-flex h-11 items-center gap-2 rounded-xl border border-white/10 bg-white/[0.05] px-5 max-sm:min-w-0 max-sm:flex-1 max-sm:justify-center text-sm font-medium text-zinc-200">
            {!isEmpty && <Loader2 className="h-4 w-4 animate-spin text-zinc-400" />}
            {isReplacing
              ? 'Replacing release...'
              : isFinalizing
                ? 'Adding to the library...'
                : isEmpty
                  ? 'Not Installed'
                  : 'Loading episodes...'}
          </div>
        )}

        {canDownload && (
          <button
            onClick={() => onOpenReleases(item)}
            aria-label={isReplacing ? 'Replacing release' : 'Pick Release'}
            className={`${SECONDARY_BUTTON_CLASS} max-sm:w-11 max-sm:px-0`}
          >
            {isReplacing ? (
              <Loader2 className="h-4 w-4 animate-spin text-zinc-400" />
            ) : (
              <Download className="h-4 w-4 text-zinc-400" />
            )}
            <span className="max-sm:hidden">{isReplacing ? 'Replacing...' : 'Pick Release'}</span>
          </button>
        )}

        <ActionMenu
          ariaLabel="More actions"
          actions={readyActions}
          size="md"
          isLoading={isLoading}
        />
      </div>
    );
  }

  const download = summarizeDownloads(item.downloads);
  if (!isAdmin) {
    // A download shows its own card below
    if (download) return null;
    return <p className="col-span-2 text-sm font-medium text-zinc-400">Not Installed</p>;
  }

  if (isMovieFormat(item.format) && download && !download.needsAttention) return null;

  const canPick = canDownload && !isUnreleasedTitle(item);
  const savedActions: MenuAction[] =
    onOpenArtwork && item.inWatchlist && item.tmdbId > 0
      ? [{ label: 'Change Artwork', icon: ImageIcon, onSelect: () => onOpenArtwork(item) }]
      : [];

  if (onEditCollections && item.inWatchlist) {
    savedActions.push({
      label: 'Edit Collections',
      icon: LibraryBig,
      onSelect: () => onEditCollections(item),
    });
  }

  return (
    <div className="relative z-20 col-span-2 flex flex-wrap items-center gap-2.5">
      {canPick && (
        <button
          onClick={() => onOpenReleases(item)}
          className={`${PRIMARY_BUTTON_CLASS} max-sm:min-w-0 max-sm:flex-1`}
        >
          <Download className="h-4 w-4" />
          Pick Release
        </button>
      )}
      <button
        onClick={() => onToggleInCatalog(item)}
        aria-label={item.inWatchlist ? 'Remove from Library' : 'Add to Library'}
        title={item.inWatchlist ? 'Remove from Library' : 'Add to Library'}
        className={`${canPick || item.inWatchlist ? SECONDARY_BUTTON_CLASS : PRIMARY_BUTTON_CLASS} ${
          canPick ? 'max-sm:w-11 max-sm:px-0' : 'max-sm:min-w-0 max-sm:flex-1'
        }`}
      >
        <Bookmark className={`h-4 w-4 ${item.inWatchlist ? 'fill-current' : ''}`} />
        <span className={canPick ? 'max-sm:hidden' : ''}>
          {item.inWatchlist ? 'In Library' : 'Add to Library'}
        </span>
      </button>
      <ActionMenu ariaLabel="More actions" actions={savedActions} size="md" />
    </div>
  );
}
