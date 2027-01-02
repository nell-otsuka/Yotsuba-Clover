import { createMediaMenuResolver, type TitleMenuEnv } from '../components/media/titleMenuActions';
import type { MediaMenuResolver } from '../components/ui/MediaMenuContext';
import type { AppController } from '../hooks/useAppController';
import type { MediaItem } from '../types';

/** Connects the global context menu resolver to app navigation, playback, and library actions. */
export function buildMediaMenuResolver(controller: AppController): MediaMenuResolver {
  const { data, nav, modals, watch, external, itemActions } = controller;
  const env: TitleMenuEnv = {
    isAdmin: data.accounts.isAdmin,
    hasExternalPlayers: Boolean(external.players),
    automatic: itemActions.automatic,
    onOpen: nav.openItem,
    onWatch: (item: MediaItem, inMpv = false) => watch.watchTitle(item, inMpv),
    onWatchEpisode: watch.watchItem,
    onRewatch: (item: MediaItem, season?: number, inMpv = false) =>
      void watch.askRewatch(item, inMpv, season),
    onStopRewatch: (item: MediaItem) => void data.library.changeRewatch(item, null),
    onMark: itemActions.askToMark,
    onLeaveContinueWatching: (item: MediaItem) => void data.library.leaveContinueWatching(item),
    onOpenReleases: (item: MediaItem, season?: number, episode?: number) =>
      void itemActions.openReleases(item, season, episode),
    onToggleInCatalog: (item: MediaItem) => void data.library.toggleInCatalog(item),
    onOpenArtwork: (item: MediaItem) => modals.setArtworkItem(item),
    onEditCollections: (item: MediaItem) => modals.setCollectionsItem(item),
    onChangeLink: (item: MediaItem) => modals.setLinkItem(item),
    onFetchSubtitles: (item: MediaItem, season?: number, episode?: number) =>
      modals.setSubtitlesRequest({ item, season, episode }),
    onDeleteTitle: itemActions.askDeleteTitle,
    onDeleteSeason: itemActions.askDeleteSeason,
  };
  return createMediaMenuResolver(env, data.features);
}
