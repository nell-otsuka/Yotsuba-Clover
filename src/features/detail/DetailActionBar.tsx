import { Bookmark, Download, Loader2 } from 'lucide-react';
import { ActionMenu } from '../../components/ui/ActionMenu';
import { PRIMARY_BUTTON_CLASS, SECONDARY_BUTTON_CLASS } from '../../components/ui/buttonClasses';
import { WatchButton } from '../../components/ui/WatchButton';
import type { AutoDownloads } from '../../hooks/useAutoDownloads';
import { useFeatures } from '../../hooks/useFeatures';
import type { MediaItem } from '../../types';
import { isRunning, summarizeDownloads } from '../../utils/downloads';
import { isMovieFormat } from '../../utils/format';
import { isUnreleasedTitle } from '../../utils/mediaFilters';
import type { SeasonGroup } from '../../utils/seasons';
import { buildReadyMenuActions, buildSavedMenuActions } from './detailActionMenu';

export interface DetailActionBarState {
  /** The menu waits until every action is known. */
  isLoading?: boolean;
  /** For one season, without what belongs to the whole title. */
  isSeason?: boolean;
  hasPlayableMedia: boolean;
  isAdmin: boolean;
  hasExternalPlayers: boolean;
  /** Seasons that can be deleted on their own. */
  deletableSeasons?: SeasonGroup[];
}

export interface DetailActionBarHandlers {
  /** Missing when nothing was seen yet. */
  onRewatch?: () => void;
  onStopRewatch: () => void;
  onWatch: (item: MediaItem) => void;
  onPlayMpv: (item: MediaItem) => void;
  onOpenReleases: (item: MediaItem) => void;
  onOpenArtwork?: (item: MediaItem) => void;
  onEditCollections?: (item: MediaItem) => void;
  /** For the card of an AniList entry. */
  onChangeLink?: (item: MediaItem) => void;
  /** Missing where nothing can be downloaded. */
  automatic?: AutoDownloads;
  onDeleteTitle: (item: MediaItem) => void;
  onFetchSubtitles: (item: MediaItem) => void;
  onToggleInCatalog: (item: MediaItem) => void;
  /** What can be marked by hand, missing when there is nothing left to mark that way. */
  onMarkWatched?: () => void;
  onMarkNotWatched?: () => void;
  onDeleteSeason?: (season: number) => void;
}

export interface DetailActionBarProps {
  item: MediaItem;
  state: DetailActionBarState;
  handlers: DetailActionBarHandlers;
}

function getReadyStatusText(isReplacing: boolean, isFinalizing: boolean, isEmpty: boolean): string {
  if (isReplacing) return 'Replacing release...';
  if (isFinalizing) return 'Adding to the library...';
  if (isEmpty) return 'Not Installed';
  return 'Loading episodes...';
}

function MissingSeasonActions({
  item,
  canDownload,
  onOpenReleases,
}: {
  item: MediaItem;
  canDownload: boolean;
  onOpenReleases: (item: MediaItem) => void;
}) {
  const isUpcoming = item.releaseStatus === 'Upcoming';
  // A running download shows its own card below
  if (item.downloads?.some(isRunning)) return null;
  return (
    <div className="relative z-20 col-span-2 flex flex-wrap items-center gap-2.5">
      {canDownload && !isUpcoming ? (
        <button
          type="button"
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

function ReadyActions({
  item,
  state,
  handlers,
  canDownload,
  canDelete,
}: {
  item: MediaItem;
  state: DetailActionBarState;
  handlers: DetailActionBarHandlers;
  canDownload: boolean;
  canDelete: boolean;
}) {
  const isFinalizing = Boolean(item.downloads?.some((d) => d.step === 'importing'));
  const isReplacing = Boolean(item.downloads?.some((d) => d.replacing && isRunning(d)));
  // The episodes are here, and none of them is installed anymore
  const isEmpty = Boolean(item.episodes?.length) && !isReplacing && !isFinalizing;
  const readyActions = buildReadyMenuActions(item, state, handlers, canDelete);

  return (
    <div className="relative z-20 col-span-2 flex flex-wrap items-center gap-2.5">
      {state.hasPlayableMedia ? (
        <WatchButton item={item} onWatch={handlers.onWatch} />
      ) : (
        <div className="inline-flex h-11 items-center gap-2 rounded-xl border border-white/10 bg-white/[0.05] px-5 max-sm:min-w-0 max-sm:flex-1 max-sm:justify-center text-sm font-medium text-zinc-200">
          {!isEmpty && <Loader2 className="h-4 w-4 animate-spin text-zinc-400" />}
          {getReadyStatusText(isReplacing, isFinalizing, isEmpty)}
        </div>
      )}

      {canDownload && (
        <button
          type="button"
          onClick={() => handlers.onOpenReleases(item)}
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
        isLoading={state.isLoading}
      />
    </div>
  );
}

function UninstalledActions({
  item,
  isAdmin,
  canDownload,
  handlers,
}: {
  item: MediaItem;
  isAdmin: boolean;
  canDownload: boolean;
  handlers: DetailActionBarHandlers;
}) {
  const download = summarizeDownloads(item.downloads);
  if (!isAdmin) {
    // A download shows its own card below
    if (download) return null;
    return <p className="col-span-2 text-sm font-medium text-zinc-400">Not Installed</p>;
  }

  if (isMovieFormat(item.format) && download && !download.needsAttention) return null;

  const canPick = canDownload && !isUnreleasedTitle(item);
  const savedActions = buildSavedMenuActions(item, handlers);
  const catalogLabel = item.inWatchlist ? 'Remove from Library' : 'Add to Library';

  return (
    <div className="relative z-20 col-span-2 flex flex-wrap items-center gap-2.5">
      {canPick && (
        <button
          type="button"
          onClick={() => handlers.onOpenReleases(item)}
          className={`${PRIMARY_BUTTON_CLASS} max-sm:min-w-0 max-sm:flex-1`}
        >
          <Download className="h-4 w-4" />
          Pick Release
        </button>
      )}
      <button
        type="button"
        onClick={() => handlers.onToggleInCatalog(item)}
        aria-label={catalogLabel}
        title={catalogLabel}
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

export function DetailActionBar({ item, state, handlers }: DetailActionBarProps) {
  const features = useFeatures();
  const hasUnlistedOnly =
    Boolean(item.entryId) &&
    !isMovieFormat(item.format) &&
    Boolean(item.episodes?.length) &&
    item.episodes!.every((ep) => ep.unlisted);
  const canDownload =
    state.isAdmin && features.canDownload(item.format) && item.tmdbId > 0 && !hasUnlistedOnly;
  const canDelete = features.canDelete(item.format);

  if (state.isSeason && !state.hasPlayableMedia) {
    return (
      <MissingSeasonActions
        item={item}
        canDownload={canDownload}
        onOpenReleases={handlers.onOpenReleases}
      />
    );
  }

  if (item.libraryStatus === 'ready') {
    return (
      <ReadyActions
        item={item}
        state={state}
        handlers={handlers}
        canDownload={canDownload}
        canDelete={canDelete}
      />
    );
  }

  return (
    <UninstalledActions
      item={item}
      isAdmin={state.isAdmin}
      canDownload={canDownload}
      handlers={handlers}
    />
  );
}
