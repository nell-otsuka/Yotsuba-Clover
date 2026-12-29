import {
  CalendarCheck,
  CalendarX,
  ExternalLink,
  Image as ImageIcon,
  LibraryBig,
  Link,
  RotateCcw,
  Square,
  Subtitles,
  Trash2,
} from 'lucide-react';
import { MARK_NOT_WATCHED, MARK_WATCHED } from '../../components/media/markActions';
import type { MenuAction } from '../../components/ui/ActionMenu';
import type { MediaItem } from '../../types';
import { formatGB, nameSeason } from '../../utils/downloads';
import { hasMoreToCome } from '../../utils/mediaFilters';
import { sumSize } from '../../utils/seasons';
import { findWaiting, isSeen } from '../../utils/watchAction';
import type { DetailActionBarHandlers, DetailActionBarState } from './DetailActionBar';

const describeSize = (sizeGB?: number) => (sizeGB ? ` (${formatGB(sizeGB)})` : '');

function buildLinkAction(item: MediaItem, { onChangeLink }: DetailActionBarHandlers): MenuAction[] {
  if (!item.entryId || !onChangeLink) return [];
  return [{ label: 'Change Link', icon: Link, onSelect: () => onChangeLink(item) }];
}

/** For what is not out yet. Sonarr and Radarr download it then. */
function buildAutomaticAction(item: MediaItem, { automatic }: DetailActionBarHandlers): MenuAction[] {
  if (!automatic?.isKnown || item.tmdbId <= 0) return [];
  const isOn = automatic.isOn(item);
  if (!isOn && !hasMoreToCome(item)) return [];
  return [
    {
      label: isOn ? 'Stop Automatic Download' : 'Download Automatically',
      icon: isOn ? CalendarX : CalendarCheck,
      onSelect: () => automatic.toggle(item),
    },
  ];
}

function buildPlaybackReadyActions(
  item: MediaItem,
  hasExternalPlayers: boolean,
  handlers: DetailActionBarHandlers
): MenuAction[] {
  const actions: MenuAction[] = [];
  if (hasExternalPlayers) {
    actions.push({
      label: 'Open in MPV',
      icon: ExternalLink,
      onSelect: () => handlers.onPlayMpv(item),
    });
  }
  if (item.rewatch) {
    actions.push({ label: 'Stop Rewatch', icon: Square, onSelect: handlers.onStopRewatch });
  } else if (handlers.onRewatch && (findWaiting(item) || !isSeen(item))) {
    actions.push({ label: 'Rewatch', icon: RotateCcw, onSelect: handlers.onRewatch });
  }
  if (handlers.onMarkWatched) actions.push({ ...MARK_WATCHED, onSelect: handlers.onMarkWatched });
  if (handlers.onMarkNotWatched) {
    actions.push({ ...MARK_NOT_WATCHED, onSelect: handlers.onMarkNotWatched });
  }
  return actions;
}

function buildAdminReadyActions(
  item: MediaItem,
  state: DetailActionBarState,
  handlers: DetailActionBarHandlers,
  canDelete: boolean
): MenuAction[] {
  const actions = state.isSeason ? [] : buildAutomaticAction(item, handlers);
  if (!state.isSeason && handlers.onOpenArtwork && item.jellyfinId) {
    actions.push({
      label: 'Change Artwork',
      icon: ImageIcon,
      onSelect: () => handlers.onOpenArtwork?.(item),
    });
  }
  if (!state.isSeason && handlers.onEditCollections) {
    actions.push({
      label: 'Edit Collections',
      icon: LibraryBig,
      onSelect: () => handlers.onEditCollections?.(item),
    });
  }
  actions.push(...buildLinkAction(item, handlers), {
    label: 'Manage Subtitles',
    icon: Subtitles,
    onSelect: () => handlers.onFetchSubtitles(item),
  });
  if (canDelete) {
    for (const { seasonNum, episodes } of state.deletableSeasons ?? []) {
      actions.push({
        label: `Delete ${nameSeason(item, seasonNum)}${describeSize(sumSize(episodes))}`,
        icon: Trash2,
        isDangerous: true,
        onSelect: () => handlers.onDeleteSeason?.(seasonNum),
      });
    }
    if (!state.isSeason) {
      actions.push({
        label: `Delete Files${describeSize(item.sizeGB)}`,
        icon: Trash2,
        isDangerous: true,
        onSelect: () => handlers.onDeleteTitle(item),
      });
    }
  }
  return actions;
}

export function buildReadyMenuActions(
  item: MediaItem,
  state: DetailActionBarState,
  handlers: DetailActionBarHandlers,
  canDelete: boolean
): MenuAction[] {
  const playback = buildPlaybackReadyActions(item, state.hasExternalPlayers, handlers);
  if (!state.isAdmin) return playback;
  return [...playback, ...buildAdminReadyActions(item, state, handlers, canDelete)];
}

export function buildSavedMenuActions(
  item: MediaItem,
  handlers: DetailActionBarHandlers
): MenuAction[] {
  const actions = buildAutomaticAction(item, handlers);
  if (handlers.onOpenArtwork && item.inWatchlist && item.tmdbId > 0) {
    actions.push({
      label: 'Change Artwork',
      icon: ImageIcon,
      onSelect: () => handlers.onOpenArtwork?.(item),
    });
  }
  if (handlers.onEditCollections && item.inWatchlist) {
    actions.push({
      label: 'Edit Collections',
      icon: LibraryBig,
      onSelect: () => handlers.onEditCollections?.(item),
    });
  }
  return [...actions, ...buildLinkAction(item, handlers)];
}
