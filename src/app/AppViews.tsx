import { useMemo } from 'react';
import { MoreLikeThis } from '../components/media/MoreLikeThis';
import { DetailView } from '../features/detail/DetailView';
import { CategoryHome } from '../features/home/CategoryHome';
import { ScheduleView } from '../features/schedule/ScheduleView';
import type { AppController } from '../hooks/useAppController';
import type { MediaItem, UserAccount } from '../types';
import { findSequel } from '../utils/animeCards';
import { isInCollection } from '../utils/collections';
import { isMovieFormat } from '../utils/format';
import type { AppRoute, CollectionQuery } from '../utils/routes';
import { AdminViews } from './AppAdminViews';
import { SettingsView, WatchView } from './appLazyViews';

function renderWatchRoute(
  ctrl: AppController,
  currentUser: UserAccount,
  route: Extract<AppRoute, { kind: 'watch' }>
) {
  const item = ctrl.nav.watchingItem;
  if (!item) return null;
  const isAdmin = ctrl.data.accounts.isAdmin;
  const openReleases = (it: MediaItem, season?: number, ep?: number) =>
    void ctrl.itemActions.openReleases(it, season, ep);
  const startInMpv =
    ctrl.watch.watchInMpv ||
    Boolean(ctrl.external.players?.mpv && currentUser.defaultPlayer === 'mpv');
  const sequel = findSequel(item, ctrl.data.items);
  const showRelated = item.episodes || item.isDetailLoaded || isMovieFormat(item.format);

  return (
    <div className="flex flex-col gap-8 pb-16 max-md:gap-6">
      <WatchView
        // Another title is another player
        key={item.id}
        item={item}
        currentUser={currentUser}
        sync={ctrl.data.sync}
        initial={{
          season: route.season,
          episode: route.episode,
          watchThresholds: ctrl.data.accounts.watchThresholds,
          subtitlesVersion: ctrl.modals.subtitlesVersion,
          sequel: sequel && { title: sequel.title, onOpen: () => ctrl.watch.watchTitle(sequel) },
        }}
        externalPlayer={{
          hasExternalPlayers: Boolean(ctrl.external.players),
          startInMpv,
          onRequireMpv: ctrl.external.requireMpv,
          onLaunchExternalMpv: ctrl.external.launchMpv,
        }}
        actions={{
          onEpisodeChange: (season: number, episode: number) =>
            ctrl.router.replaceRoute(
              { kind: 'watch', itemId: item.id, season, episode },
              { scrollTop: false }
            ),
          onBackToDetail: () => ctrl.router.goUpTo({ kind: 'title', itemId: item.id }),
          onWatchProgress: ctrl.data.library.recordWatchProgress,
          onSaveProgress: ctrl.data.library.saveWatchProgress,
          onOpenReleases: openReleases,
          onManageSubtitles: isAdmin
            ? (it: MediaItem, ep?: { season: number; episode: number }) =>
                ctrl.modals.setSubtitlesRequest({ item: it, season: ep?.season, episode: ep?.episode })
            : undefined,
          onUpdateProfile: (patch: Partial<UserAccount>) =>
            void ctrl.data.accounts.updateMyProfile(patch),
          onSaveRooms: ctrl.watch.saveRooms,
          onNotify: ctrl.notify,
        }}
      />
      <div className={showRelated ? 'contents' : 'hidden'}>
        <MoreLikeThis
          item={item}
          allItems={ctrl.data.items}
          onOpenItem={ctrl.nav.openItem}
          onWatchItem={(it) => ctrl.watch.watchTitle(it)}
          onDownload={isAdmin ? (it) => openReleases(it) : undefined}
          onToggleInCatalog={isAdmin ? (it) => void ctrl.data.library.toggleInCatalog(it) : undefined}
        />
      </div>
    </div>
  );
}

function renderDetailRoute(
  ctrl: AppController,
  currentUser: UserAccount,
  route: Extract<AppRoute, { kind: 'title' }>
) {
  const item = ctrl.nav.selectedItem;
  if (!item) return null;
  const { isAdmin, canViewAdmin } = ctrl.data.accounts;
  const lib = ctrl.data.library;

  return (
    <DetailView
      // Another title or season is another page
      key={`${item.id}:${route.season ?? 'title'}`}
      item={item}
      season={route.season}
      allItems={ctrl.data.items}
      downloadActions={ctrl.itemActions.downloadActions}
      capabilities={{
        isAdmin,
        canViewAdmin,
        hasExternalPlayers: Boolean(ctrl.external.players),
        aniListConnected: currentUser.anilistConnected,
      }}
      navigation={{
        onBack: ctrl.nav.leaveTitle,
        onOpenItem: ctrl.nav.openItem,
        onOpenSeason: (it: MediaItem, season: number | 'all') =>
          ctrl.router.pushRoute({ kind: 'title', itemId: it.id, season }),
        onWatchItem: (it: MediaItem) => ctrl.watch.watchTitle(it),
        onWatchEpisode: ctrl.watch.watchItem,
        onPlayMpv: (it: MediaItem) => ctrl.watch.watchTitle(it, true),
      }}
      actions={{
        onRewatch: (it: MediaItem, season?: number, inMpv?: boolean) =>
          void ctrl.watch.askRewatch(it, inMpv, season),
        onStopRewatch: (it: MediaItem) => lib.changeRewatch(it, null),
        onDeleteSeason: ctrl.itemActions.askDeleteSeason,
        onOpenReleases: (it: MediaItem, season?: number, ep?: number) =>
          void ctrl.itemActions.openReleases(it, season, ep),
        onOpenArtwork: isAdmin ? (it: MediaItem) => ctrl.modals.setArtworkItem(it) : undefined,
        onChangeLink: isAdmin ? (it: MediaItem) => ctrl.modals.setLinkItem(it) : undefined,
        automatic: ctrl.itemActions.automatic,
        onEditCollections: isAdmin
          ? (it: MediaItem) => ctrl.modals.setCollectionsItem(it)
          : undefined,
        onDeleteTitle: ctrl.itemActions.askDeleteTitle,
        onFetchSubtitles: (it: MediaItem, season?: number) =>
          ctrl.modals.setSubtitlesRequest({ item: it, season }),
        onMark: ctrl.itemActions.askToMark,
        onToggleInCatalog: (it: MediaItem) => void lib.toggleInCatalog(it),
        onAniListChanged: () => void lib.refreshLibrary().then(() => lib.loadItemDetail(item)),
        onNotify: ctrl.notify,
      }}
    />
  );
}

interface CollectionRouteProps {
  ctrl: AppController;
  currentUser: UserAccount;
  route: Extract<AppRoute, { kind: 'collection' }>;
}

function CollectionRoute({ ctrl, currentUser, route }: CollectionRouteProps) {
  const { data, nav, router, watch, itemActions } = ctrl;
  const { openedCollection } = nav;
  const items = useMemo(
    () =>
      openedCollection
        ? data.allVisibleItems.filter((i) => isInCollection(i, openedCollection))
        : [],
    [data.allVisibleItems, openedCollection]
  );
  if (!openedCollection) return null;

  return (
    <CategoryHome
      key={route.id}
      collection={openedCollection}
      query={route.query}
      onQueryChange={(query: CollectionQuery) =>
        router.replaceRoute({ kind: 'collection', id: route.id, query })
      }
      bannerRotationSec={data.general.settings.bannerRotationSec}
      items={items}
      allItems={data.items}
      loading={!data.library.libraryLoaded}
      permissions={{
        isAdmin: data.accounts.isAdmin,
        canViewAdmin: data.accounts.canViewAdmin,
        aniListConnected: data.features.anilist && currentUser.anilistConnected,
      }}
      scheduleState={{
        events: data.library.schedule,
        isLoading: data.library.scheduleState === 'loading',
      }}
      actions={{
        onOpenItem: nav.openItem,
        onOpenUnknown: nav.openUnknown,
        onWatchItem: (it: MediaItem) => watch.watchTitle(it),
        onMark: itemActions.askToMark,
        onLeaveContinueWatching: (it: MediaItem) => void data.library.leaveContinueWatching(it),
        onDownload: (it: MediaItem) => void itemActions.openReleases(it),
        onGoToDiscover: () => nav.openTab('discover'),
        onGoToSchedule: () => nav.openTab('schedule'),
      }}
    />
  );
}

function renderSettingsRoute(
  ctrl: AppController,
  currentUser: UserAccount,
  route: Extract<AppRoute, { kind: 'settings' }>
) {
  const { data, modals, nav, external, itemActions, desktopUpdate, notify } = ctrl;
  return (
    <SettingsView
      currentUser={currentUser}
      accounts={data.accounts.accounts}
      section={route.section}
      onSelectSection={nav.openSettingsAt}
      items={data.items}
      app={{
        desktopUpdate,
        externalPlayers: external.players,
        generalSettings: data.general.settings,
        hostChoices: data.general.choices,
        generalSaving: data.general.saving,
        serviceHealth: data.system.services,
        serviceToOpen: modals.serviceToOpen,
        onUpdateGeneral: data.general.updateSettings,
        onChooseExternalPlayer: external.choose,
        onLibrariesChanged: data.general.reloadLibraries,
        onServicesChanged: data.handleHostChanged,
        onLibraryChanged: () => void data.library.refreshLibrary(),
        onNotify: notify,
      }}
      profileActions={{
        onUpdateProfile: (patch: Partial<UserAccount>) => void data.accounts.updateMyProfile(patch),
        onUploadAvatar: data.accounts.uploadAvatar,
        onRemoveAvatar: () => void data.accounts.removeAvatar(),
        onChangePassword: data.accounts.changeMyPassword,
      }}
      userAdminActions={{
        onAddUser: itemActions.handleAddUser,
        onChangeUserRole: itemActions.askToChangeRole,
        onResetUserPassword: data.accounts.resetUserPassword,
        onDeleteUser: itemActions.handleDeleteUser,
      }}
    />
  );
}

interface AppViewsProps {
  controller: AppController;
  currentUser: UserAccount;
}

/** Renders the active routed view using the composed application controller. */
export function AppViews({ controller, currentUser }: AppViewsProps) {
  const { route } = controller.router;
  if (route.kind === 'watch') return renderWatchRoute(controller, currentUser, route);
  if (route.kind === 'title') return renderDetailRoute(controller, currentUser, route);
  if (route.kind === 'collection') {
    return <CollectionRoute ctrl={controller} currentUser={currentUser} route={route} />;
  }
  if (route.kind === 'schedule') {
    return (
      <ScheduleView
        events={controller.data.library.schedule}
        allItems={controller.data.items}
        openCollection={route.collection}
        onSelectCollection={(collection) =>
          controller.router.replaceRoute({ kind: 'schedule', collection }, { scrollTop: false })
        }
        state={controller.data.library.scheduleState}
        onRetry={() => void controller.data.library.refreshSchedule()}
        onOpenItem={controller.nav.openItem}
        onOpenUnknown={controller.nav.openUnknown}
        automatic={controller.itemActions.automatic}
      />
    );
  }
  if (route.kind === 'settings') return renderSettingsRoute(controller, currentUser, route);
  if (controller.data.accounts.canViewAdmin) {
    return <AdminViews controller={controller} currentUser={currentUser} route={route} />;
  }
  return null;
}
