import {
  Bookmark,
  CalendarCheck,
  CalendarX,
  Download,
  ExternalLink,
  Image as ImageIcon,
  Info,
  LibraryBig,
  Link,
  Play,
  RotateCcw,
  Square,
  Subtitles,
  Trash2,
  X,
} from 'lucide-react';
import type { MarkChoice } from '../../api/libraryApi';
import type { MediaItem } from '../../types';
import { formatGB } from '../../utils/downloads';
import type { Features } from '../../utils/features';
import { formatEpisodeName, formatSeason, isMovieFormat } from '../../utils/format';
import { hasMoreToCome, isUnreleasedTitle } from '../../utils/mediaFilters';
import { computeSummaryMarks } from '../../utils/seasons';
import { canWatch, formatWatchLabel, isSeen } from '../../utils/watchAction';
import type { MenuAction } from '../ui/ActionMenu';
import type { MediaMenuResolver, TitleMenuOptions } from '../ui/MediaMenuContext';
import { buildEpisodeContextActions, buildSeasonContextActions } from './episodeMenuActions';
import { MARK_NOT_WATCHED, MARK_WATCHED } from './markActions';

export interface TitleMenuEnv {
  isAdmin: boolean;
  hasExternalPlayers: boolean;
  automatic?: {
    isKnown: boolean;
    isOn: (item: MediaItem) => boolean;
    toggle: (item: MediaItem) => void;
  };
  onOpen: (item: MediaItem) => void;
  onWatch: (item: MediaItem, inMpv?: boolean) => void;
  onWatchEpisode: (item: MediaItem, epNumber: number | undefined, seasonNum: number, inMpv?: boolean) => void;
  onRewatch: (item: MediaItem, season?: number, inMpv?: boolean) => void;
  onStopRewatch: (item: MediaItem) => void;
  onMark: (item: MediaItem, choice: MarkChoice) => void;
  onLeaveContinueWatching: (item: MediaItem) => void;
  onOpenReleases: (item: MediaItem, season?: number, episode?: number) => void;
  onToggleInCatalog: (item: MediaItem) => void;
  onOpenArtwork: (item: MediaItem) => void;
  onEditCollections: (item: MediaItem) => void;
  onChangeLink: (item: MediaItem) => void;
  onFetchSubtitles: (item: MediaItem, season?: number, episode?: number) => void;
  onDeleteTitle: (item: MediaItem) => void;
  onDeleteSeason: (item: MediaItem, seasonNum: number) => void;
}

const describeSize = (sizeGB?: number) => (sizeGB ? ` (${formatGB(sizeGB)})` : '');

const isUnlistedOnly = (item: MediaItem) =>
  Boolean(item.entryId) &&
  !isMovieFormat(item.format) &&
  Boolean(item.episodes?.length) &&
  item.episodes!.every((ep) => ep.unlisted);

function pushAutoDownload(actions: MenuAction[], item: MediaItem, env: TitleMenuEnv): void {
  if (!env.isAdmin || !env.automatic?.isKnown || item.tmdbId <= 0) return;
  const isOn = env.automatic.isOn(item);
  if (!isOn && !hasMoreToCome(item)) return;
  actions.push({
    label: isOn ? 'Stop Automatic Download' : 'Download Automatically',
    icon: isOn ? CalendarX : CalendarCheck,
    onSelect: () => env.automatic?.toggle(item),
  });
}

function pushReadyTitleActions(
  actions: MenuAction[],
  item: MediaItem,
  env: TitleMenuEnv,
  options?: TitleMenuOptions
): void {
  if (options?.isContinueWatching) {
    const season = item.resumeSeason ?? 1;
    const code = item.resumeEpisode ? formatEpisodeName(item, item.resumeEpisode, season) : '';
    actions.push(
      {
        ...MARK_WATCHED,
        ...(code ? { label: `Mark ${code} as Watched` } : {}),
        onSelect: () =>
          env.onMark(item, {
            watched: true,
            episodes: item.resumeEpisode ? [{ season, number: item.resumeEpisode }] : undefined,
          }),
      },
      {
        label: 'Remove from Continue Watching',
        icon: X,
        onSelect: () => (options.onLeaveContinueWatching ?? env.onLeaveContinueWatching)(item),
      }
    );
    return;
  }
  const hasProgress = Boolean(item.resumeEpisode || item.resumeMinutes || item.lastPlayedAt);
  if (item.rewatch) {
    actions.push({ label: 'Stop Rewatch', icon: Square, onSelect: () => env.onStopRewatch(item) });
  } else if (!isSeen(item) && hasProgress) {
    actions.push({ label: 'Rewatch', icon: RotateCcw, onSelect: () => env.onRewatch(item) });
  }
  const marks = computeSummaryMarks(item);
  if (marks.canMark) actions.push({ ...MARK_WATCHED, onSelect: () => env.onMark(item, { watched: true }) });
  if (marks.canUnmark) actions.push({ ...MARK_NOT_WATCHED, onSelect: () => env.onMark(item, { watched: false }) });
}

function pushAdminLibraryActions(
  actions: MenuAction[],
  item: MediaItem,
  env: TitleMenuEnv,
  features: Features,
  options?: TitleMenuOptions
): void {
  const isReady = item.libraryStatus === 'ready';
  const allowToggle = options?.allowToggleInCatalog !== false && Boolean(options?.onToggleInCatalog || item.inWatchlist);
  if (!isReady && allowToggle) {
    const toggle = options?.onToggleInCatalog ?? env.onToggleInCatalog;
    actions.push({
      label: item.inWatchlist ? 'Remove from Library' : 'Add to Library',
      icon: Bookmark,
      onSelect: () => toggle(item),
    });
  }
  const canPick = features.canDownload(item.format) && item.tmdbId > 0 && !isUnreleasedTitle(item) && !isUnlistedOnly(item);
  if (canPick) {
    const pick = () =>
      options?.releaseSeason !== undefined
        ? env.onOpenReleases(item, options.releaseSeason)
        : (options?.onDownload ?? env.onOpenReleases)(item);
    actions.push({ label: 'Pick Release', icon: Download, onSelect: pick });
  }
  pushAutoDownload(actions, item, env);
}

function pushAdminManageActions(
  actions: MenuAction[],
  item: MediaItem,
  env: TitleMenuEnv,
  features: Features
): void {
  const isReady = item.libraryStatus === 'ready';
  const canArtwork = isReady ? Boolean(item.jellyfinId) : item.inWatchlist && item.tmdbId > 0;
  if (canArtwork) {
    actions.push({ label: 'Change Artwork', icon: ImageIcon, onSelect: () => env.onOpenArtwork(item) });
  }
  if (isReady || item.inWatchlist) {
    actions.push({ label: 'Edit Collections', icon: LibraryBig, onSelect: () => env.onEditCollections(item) });
  }
  if (item.entryId) {
    actions.push({ label: 'Change Link', icon: Link, onSelect: () => env.onChangeLink(item) });
  }
  if (isReady) {
    actions.push({ label: 'Manage Subtitles', icon: Subtitles, onSelect: () => env.onFetchSubtitles(item) });
  }
  if (isReady && features.canDelete(item.format)) {
    actions.push({
      label: `Delete Files${describeSize(item.sizeGB)}`,
      icon: Trash2,
      isDangerous: true,
      onSelect: () => env.onDeleteTitle(item),
    });
  }
}

export function buildTitleContextActions(
  item: MediaItem,
  env: TitleMenuEnv,
  features: Features,
  options?: TitleMenuOptions
): MenuAction[] {
  const actions: MenuAction[] = [];
  if (canWatch(item)) {
    const watch = options?.onWatch ?? env.onWatch;
    actions.push({
      label: formatWatchLabel(item),
      icon: isSeen(item) ? RotateCcw : Play,
      onSelect: () => watch(item),
    });
    if (env.hasExternalPlayers) {
      actions.push({ label: 'Open in MPV', icon: ExternalLink, onSelect: () => env.onWatch(item, true) });
    }
  }
  if (!options?.hideOpenDetails) {
    const open = options?.onOpen ?? env.onOpen;
    actions.push({ label: 'Open Details', icon: Info, onSelect: () => open(item) });
  }
  if (item.libraryStatus === 'ready') pushReadyTitleActions(actions, item, env, options);
  if (env.isAdmin) {
    pushAdminLibraryActions(actions, item, env, features, options);
    pushAdminManageActions(actions, item, env, features);
  }
  return actions;
}

export function createMediaMenuResolver(env: TitleMenuEnv, features: Features): MediaMenuResolver {
  return {
    getTitleActions(item, options) {
      const actions = buildTitleContextActions(item, env, features, options);
      return actions.length > 0 ? { title: item.title, subtitle: options?.subtitle, actions } : null;
    },
    getSeasonActions(item, group, options) {
      const actions = buildSeasonContextActions(item, group, env, features, options);
      return actions.length > 0 ? { title: formatSeason(group.seasonNum), subtitle: item.title, actions } : null;
    },
    getEpisodeActions(item, ep, earlier, options) {
      const actions = buildEpisodeContextActions(item, ep, earlier, env, features, options);
      return actions.length > 0 ? { title: ep.title, actions } : null;
    },
  };
}
