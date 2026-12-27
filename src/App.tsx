import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { libraryApi } from './api/libraryApi';
import { ServiceId } from './api/settingsApi';
import { MoreLikeThis } from './components/media/MoreLikeThis';
import { Sidebar } from './components/layout/Sidebar';
import { TopBar } from './components/layout/TopBar';
import { ArtworkPickerModal } from './components/modals/ArtworkPickerModal';
import { CommandPalette } from './components/modals/CommandPalette';
import { ConfirmDialog, ConfirmRequest } from './components/modals/ConfirmDialog';
import { ReleasePickerModal, ReleasePickerRequest } from './components/modals/ReleasePickerModal';
import { RewatchDialog, RewatchRequest } from './components/modals/RewatchDialog';
import { SubtitlesModal, SubtitlesModalRequest } from './components/modals/SubtitlesModal';
import { UpdateDialog } from './components/modals/UpdateDialog';
import { BannerImage } from './components/ui/BannerImage';
import { ToastStack } from './components/ui/ToastStack';
import { LoadingScreen } from './components/ui/LoadingScreen';
import { ViewBoundary } from './components/ui/ViewBoundary';
import { LoginScreen } from './features/auth/LoginScreen';
import { DetailView } from './features/detail/DetailView';
import { CategoryHome } from './features/home/CategoryHome';
import { TitleCollectionsDialog } from './features/collections/TitleCollectionsDialog';
import { SetupScreen } from './features/setup/SetupScreen';
import { ScheduleView } from './features/schedule/ScheduleView';
import {
  findCollection,
  findSaveFolder,
  isInCollection,
  withGenresOf,
} from './utils/collections';
import { useAccounts } from './hooks/useAccounts';
import { useDesktopUpdate } from './hooks/useDesktopUpdate';
import { useDownloads } from './hooks/useDownloads';
import { hasEscapeHandlers } from './hooks/useEscapeKey';
import { FeaturesContext } from './hooks/useFeatures';
import { useExternalPlayers } from './hooks/useExternalPlayers';
import { useGeneralSettings } from './hooks/useGeneralSettings';
import { useLibrary } from './hooks/useLibrary';
import { useRouter } from './hooks/useRouter';
import { usePatience } from './hooks/usePatience';
import { useSyncplay } from './hooks/useSyncplay';
import { useSystemState } from './hooks/useSystemState';
import { useToasts } from './hooks/useToasts';
import { useWatchParties } from './hooks/useWatchParties';
import type { MarkChoice } from './api/libraryApi';
import {
  Download,
  EpisodeItem,
  ExternalRoomRequest,
  MediaItem,
  NavTab,
  SavedRoom,
  UserAccount,
  UserRole,
  WatchParty,
} from './types';
import { storagePressureTone } from './utils/storage';
import {
  deleteSeasonRequest,
  deleteAccountRequest, deleteTitleRequest, makeAdminRequest, reconnectVpnRequest,
  cancelDownloadRequest,
  markNotWatchedRequest,
  replaceReleaseRequest,
} from './utils/confirmations';
import {
  addDownloadingTitles,
  attachDownloads,
  isEpisodeDownloading,
  isOpen,
  needsAttention,
  isReplacingRelease,
  isSameTitle,
  itemFromDownload,
  listNewSeasons,
  listSeasonDownloads,
} from './utils/downloads';
import { readFeatures } from './utils/features';
import { isMovieFormat } from './utils/format';
import { lazyView } from './utils/lazyView';
import { MAX_SAVED_ROOMS } from './utils/savedRooms';
import { restoreScroll } from './utils/restoreScroll';
import { isSeen } from './utils/watchAction';
import {
  canAccessRoute,
  homeRoute,
  isEditableElement,
  parseTmdbItemId,
  resolveRouteItem,
  routeForTab,
  routeToActiveTab,
  SettingsSectionId,
} from './utils/routes';
import {
  createDisconnectedPopoutState,
  SYNCPLAY_POPOUT_CHANNEL,
  SyncplayPopoutMessage,
  SyncplayPopoutState,
} from './utils/syncplayPopout';

const WatchView = lazyView(() => import('./features/watch/WatchView').then((m) => m.WatchView));
const SettingsView = lazyView(() =>
  import('./features/settings/SettingsView').then((m) => m.SettingsView)
);
const DiscoverView = lazyView(() =>
  import('./features/discover/DiscoverView').then((m) => m.DiscoverView)
);
const DownloadsView = lazyView(() =>
  import('./features/downloads/DownloadsView').then((m) => m.DownloadsView)
);
const StorageSection = lazyView(() =>
  import('./features/system/StorageSection').then((m) => m.StorageSection)
);
const SystemView = lazyView(() => import('./features/system/SystemView').then((m) => m.SystemView));

const PRELOAD_DELAY_MS = 1500;
const LIBRARY_RELOAD_MS = [3_000, 15_000, 35_000];

function detailHydrationKey(routeItemId: string, item: MediaItem): string {
  return `${routeItemId}:${item.id}:${item.libraryStatus}:${item.installedEpisodes ?? 0}`;
}

export default function App() {
  const { toasts, notify, dismiss } = useToasts();
  const desktopUpdate = useDesktopUpdate(notify);
  const {
    accounts,
    currentUser,
    watchThresholds,
    host,
    refreshHost,
    isAdmin,
    canViewAdmin,
    authLoading,
    isServerAnswering,
    login,
    signOut,
    updateMyProfile,
    uploadAvatar,
    removeAvatar,
    changeMyPassword,
    createUser,
    changeUserRole,
    resetUserPassword,
    deleteUser,
  } = useAccounts(notify);
  const isSignedIn = Boolean(currentUser);
  const features = useMemo(() => {
    const found = readFeatures(host);
    // Seerr knows the dates of library titles, also without Sonarr and Radarr
    return { ...found, schedule: found.schedule || found.discover };
  }, [host]);

  const {
    route,
    isInitialCanonical,
    isInitialUnknown,
    pushRoute,
    replaceRoute,
    goBackOr,
    goUpTo,
    consumePendingScroll,
  } = useRouter();

  const [openedExternalItem, setOpenedExternalItem] = useState<MediaItem | null>(null);
  const [resolvingTitleId, setResolvingTitleId] = useState<string | null>(null);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [releaseRequest, setReleaseRequest] = useState<ReleasePickerRequest | null>(null);
  const [collectionsItem, setCollectionsItem] = useState<MediaItem | null>(null);
  const [artworkItem, setArtworkItem] = useState<MediaItem | null>(null);
  const [subtitlesRequest, setSubtitlesRequest] = useState<SubtitlesModalRequest | null>(null);
  const [subtitlesVersion, setSubtitlesVersion] = useState(0);
  /** The service that Settings shows first. */
  const [serviceToOpen, setServiceToOpen] = useState<ServiceId | null>(null);
  const [confirmRequest, setConfirmRequest] = useState<ConfirmRequest | null>(null);
  const [rewatchRequest, setRewatchRequest] = useState<RewatchRequest | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [watchInMpv, setWatchInMpv] = useState(false);
  const { parties, isLoaded: arePartiesLoaded } = useWatchParties(Boolean(currentUser?.syncplayEnabled));
  const sync = useSyncplay({ currentUser, notify });

  // Mirror the live Syncplay session to any popped-out chat window without opening a second connection
  const popoutTabIdRef = useRef(
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `tab-${Date.now()}-${Math.random()}`
  );
  const popoutStateRef = useRef<SyncplayPopoutState>({
    sessionId: popoutTabIdRef.current,
    connected: false,
    roomName: '',
    serverAddress: '',
    currentFileName: '',
    assignedUsername: '',
    isReady: false,
    peers: [],
    messages: [],
    lastSeenMessageId: null,
    currentUser: null,
    accent: 'white',
  });
  popoutStateRef.current = {
    sessionId: popoutTabIdRef.current,
    connected: sync.connected,
    roomName: sync.roomName,
    serverAddress: sync.serverAddress,
    currentFileName: sync.currentFileName,
    assignedUsername: sync.assignedUsername,
    isReady: sync.isReady,
    peers: sync.peers,
    messages: sync.messages,
    lastSeenMessageId: sync.lastSeenMessageId,
    currentUser: currentUser
      ? {
          id: currentUser.id,
          displayName: currentUser.displayName,
          avatarUrl: currentUser.avatarUrl,
          accent: currentUser.accent,
          chatColor: currentUser.chatColor,
        }
      : null,
    accent: currentUser?.accent || 'white',
  };
  const popoutChannelRef = useRef<BroadcastChannel | null>(null);
  const syncActionsRef = useRef({
    sendMessage: sync.sendMessage,
    markMessagesSeen: sync.markMessagesSeen,
    setChatColor: (chatColor: string) => void updateMyProfile({ chatColor }),
    toggleReady: sync.toggleReady,
    leave: sync.leave,
  });
  syncActionsRef.current = {
    sendMessage: sync.sendMessage,
    markMessagesSeen: sync.markMessagesSeen,
    setChatColor: (chatColor: string) => void updateMyProfile({ chatColor }),
    toggleReady: sync.toggleReady,
    leave: sync.leave,
  };

  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return;
    const channel = new BroadcastChannel(SYNCPLAY_POPOUT_CHANNEL);
    popoutChannelRef.current = channel;
    channel.onmessage = (evt: MessageEvent<SyncplayPopoutMessage>) => {
      const msg = evt.data;
      if (!msg) return;
      if (msg.type === 'request-state') {
        if (popoutStateRef.current.connected) {
          channel.postMessage({
            type: 'state',
            state: popoutStateRef.current,
          } satisfies SyncplayPopoutMessage);
        }
        return;
      }
      if (msg.type === 'state') return;
      if (msg.targetSessionId && msg.targetSessionId !== popoutTabIdRef.current) return;
      if (msg.type === 'send') {
        syncActionsRef.current.sendMessage(msg.text);
      } else if (msg.type === 'mark-seen') {
        syncActionsRef.current.markMessagesSeen(msg.messageId);
      } else if (msg.type === 'set-chat-color') {
        syncActionsRef.current.setChatColor(msg.chatColor);
      } else if (msg.type === 'toggle-ready') {
        syncActionsRef.current.toggleReady();
      } else if (msg.type === 'leave') {
        syncActionsRef.current.leave();
      }
    };
    const broadcastDisconnect = () => {
      if (!popoutStateRef.current.connected) return;
      channel.postMessage({
        type: 'state',
        state: createDisconnectedPopoutState(popoutStateRef.current),
      } satisfies SyncplayPopoutMessage);
    };
    window.addEventListener('pagehide', broadcastDisconnect);
    return () => {
      window.removeEventListener('pagehide', broadcastDisconnect);
      broadcastDisconnect();
      channel.close();
      popoutChannelRef.current = null;
    };
  }, []);

  useEffect(() => {
    popoutChannelRef.current?.postMessage({
      type: 'state',
      state: popoutStateRef.current,
    } satisfies SyncplayPopoutMessage);
  }, [
    sync.connected,
    sync.roomName,
    sync.serverAddress,
    sync.currentFileName,
    sync.assignedUsername,
    sync.isReady,
    sync.peers,
    sync.messages,
    sync.lastSeenMessageId,
    currentUser,
  ]);

  const refreshLibraryRef = useRef<(() => Promise<MediaItem[] | null>) | null>(null);
  const system = useSystemState(notify, currentUser, () => void refreshLibraryRef.current?.());
  const handleHostChanged = () => {
    void refreshHost().catch(() => {});
    void refreshLibraryRef.current?.();
    void system.refreshSystem();
  };
  const general = useGeneralSettings(currentUser, notify, handleHostChanged);
  const { reload: reloadSettings } = general;
  const showsSettings = route.kind === 'settings' || collectionsItem !== null;
  useEffect(() => {
    if (isSignedIn && showsSettings) void reloadSettings();
  }, [isSignedIn, showsSettings, reloadSettings]);
  const library = useLibrary({
    notify,
    onRefreshSystem: () => void system.refreshSystem(),
    currentUser,
    watchThresholds,
    categories: host.categories,
    onItemMutated: (target, patch) => {
      setOpenedExternalItem((prev) =>
        prev &&
        (prev.id === target.id ||
          (target.tmdbId > 0 &&
            prev.tmdbId === target.tmdbId &&
            (isMovieFormat(prev.format) ? 'movie' : 'tv') === target.mediaType))
          ? { ...prev, ...patch }
          : prev
      );
    },
  });
  refreshLibraryRef.current = library.refreshLibrary;

  // Jellyfin needs a while to read new files, so the library is loaded a few times
  const openedItemRef = useRef<MediaItem | null>(null);
  const lastOpenedTitleRef = useRef<{ routeItemId: string; item: MediaItem } | null>(null);
  const reloadTimersRef = useRef<Set<ReturnType<typeof setTimeout>>>(new Set());

  const clearReloadTimers = () => {
    for (const timer of reloadTimersRef.current) {
      clearTimeout(timer);
    }
    reloadTimersRef.current.clear();
  };

  useEffect(() => {
    const timers = reloadTimersRef.current;
    return () => {
      for (const timer of timers) {
        clearTimeout(timer);
      }
      timers.clear();
    };
  }, []);

  useEffect(() => {
    if (!currentUser) {
      for (const timer of reloadTimersRef.current) {
        clearTimeout(timer);
      }
      reloadTimersRef.current.clear();
    }
  }, [currentUser]);

  const reloadAfterDownload = () => {
    void system.refreshSystem();
    for (const delay of LIBRARY_RELOAD_MS) {
      const timer = setTimeout(() => {
        reloadTimersRef.current.delete(timer);
        void system.refreshSystem();
        void library.refreshSchedule();
        void library.refreshLibrary().then((freshItems) => {
          const opened = openedItemRef.current;
          if (!opened) return;
          const freshMatch =
            freshItems?.find((m) => m.id === opened.id || isSameTitle(m, opened)) || opened;
          void library.loadItemDetail(freshMatch);
        });
      }, delay);
      reloadTimersRef.current.add(timer);
    }
  };

  const downloads = useDownloads({
    notify,
    canView: canViewAdmin && features.downloads,
    items: library.items,
    onFinished: reloadAfterDownload,
  });
  const items = useMemo(
    () => attachDownloads(library.items, downloads.downloads),
    [library.items, downloads.downloads]
  );
  const allVisibleItems = useMemo(
    () => addDownloadingTitles(items, downloads.downloads),
    [items, downloads.downloads]
  );

  const routeItemId = route.kind === 'title' || route.kind === 'watch' ? route.itemId : null;
  const isPatient = usePatience(routeItemId ?? '');

  const resolvedItem = useMemo(
    () =>
      resolveRouteItem({
        routeKind: route.kind,
        routeItemId,
        items,
        allVisibleItems,
        downloads: downloads.downloads,
        openedExternalItem,
        pinnedTitle: lastOpenedTitleRef.current,
      }),
    [route.kind, routeItemId, items, allVisibleItems, downloads.downloads, openedExternalItem]
  );

  openedItemRef.current = resolvedItem;
  if (route.kind === 'title' && resolvedItem) {
    lastOpenedTitleRef.current = { routeItemId: route.itemId, item: resolvedItem };
  } else if (route.kind !== 'title') {
    lastOpenedTitleRef.current = null;
  }

  // A title can be in several collections: it belongs to the one it was opened from
  const lastCollectionRef = useRef<string | undefined>(undefined);
  if (route.kind === 'collection') lastCollectionRef.current = route.id;
  const openedCollection = features.collections.find(
    (c) => route.kind === 'collection' && c.id === route.id
  );
  /** Also the ones this admin does not see. */
  const allCollections = general.settings.collections ?? features.collections;
  const itemCollection = findCollection(
    resolvedItem,
    features.collections,
    lastCollectionRef.current
  );
  const shownItem = useMemo(
    () => resolvedItem && withGenresOf(resolvedItem, itemCollection),
    [resolvedItem, itemCollection]
  );
  const selectedItem = route.kind === 'title' ? shownItem : null;
  const watchingItem = route.kind === 'watch' ? shownItem : null;
  const itemHome = itemCollection ? routeForTab(itemCollection.id) : homeRoute(features);

  const activeTab = routeToActiveTab(route, itemCollection?.id);

  // The first setup decides which categories exist, so no page is chosen before it
  const needsSetup = isAdmin && !host.setupDone;

  // Canonicalize non-canonical initial URLs once signed in (preserves shared links while signed out)
  const canonicalizedRef = useRef(false);
  useEffect(() => {
    if (!currentUser || needsSetup || canonicalizedRef.current) return;
    canonicalizedRef.current = true;
    const isStartPage = route.kind === 'collection' && !route.id;
    if (isInitialUnknown || (!isStartPage && !canAccessRoute(route, canViewAdmin, features))) {
      notify('This Page Is Not Available', 'Here is the start page instead', 'warning');
    }
    if (!canAccessRoute(route, canViewAdmin, features)) {
      replaceRoute(homeRoute(features), { scrollTop: true });
    } else if (!isInitialCanonical) {
      replaceRoute(route);
    }
  }, [
    currentUser,
    needsSetup,
    canViewAdmin,
    features,
    route,
    isInitialCanonical,
    isInitialUnknown,
    replaceRoute,
    notify,
  ]);

  // Redirect away from unauthorized routes whenever signed in
  useEffect(() => {
    if (!currentUser || needsSetup) return;
    if (!canAccessRoute(route, canViewAdmin, features)) {
      replaceRoute(homeRoute(features), { scrollTop: true });
    }
  }, [currentUser, needsSetup, canViewAdmin, features, route, replaceRoute]);

  const { libraryLoaded, loadItemDetail } = library;
  const routeSeason = route.kind === 'title' ? route.season : undefined;

  // Hydrate detail metadata on title/watch visits and resolve direct Discover links after refresh
  const hydratedDetailRef = useRef<string | null>(null);
  useEffect(() => {
    if (!currentUser || !routeItemId) {
      hydratedDetailRef.current = null;
      setResolvingTitleId(null);
      return;
    }

    if (resolvedItem) {
      setResolvingTitleId(null);
      if (
        route.kind === 'title' &&
        resolvedItem.id !== routeItemId &&
        !parseTmdbItemId(routeItemId)
      ) {
        replaceRoute({ kind: 'title', itemId: resolvedItem.id, season: routeSeason });
        return;
      }
      if (
        route.kind === 'watch' &&
        !resolvedItem.jellyfinId &&
        resolvedItem.libraryStatus !== 'ready'
      ) {
        replaceRoute({ kind: 'title', itemId: resolvedItem.id }, { scrollTop: true });
        return;
      }
      const detailKey = detailHydrationKey(routeItemId, resolvedItem);
      if (hydratedDetailRef.current !== detailKey) {
        hydratedDetailRef.current = detailKey;
        void loadItemDetail(resolvedItem);
      }
      return;
    }

    if (!libraryLoaded) return;
    if (
      routeItemId.startsWith('download-') &&
      canViewAdmin &&
      features.downloads &&
      !downloads.isLoaded
    )
      return;

    const tmdb =
      route.kind === 'title' && canViewAdmin && features.discover
        ? parseTmdbItemId(routeItemId)
        : null;
    if (!tmdb) {
      notify('This Title Is Not in the Library', 'It may have been removed', 'warning');
      replaceRoute(homeRoute(features), { scrollTop: true });
      return;
    }

    let cancelled = false;
    setResolvingTitleId(routeItemId);
    libraryApi
      .getTmdbDetail(tmdb.mediaType, tmdb.tmdbId)
      .then((detail) => {
        if (cancelled) return;
        const hydrated: MediaItem = {
          id: routeItemId,
          tmdbId: tmdb.tmdbId,
          category: detail.category,
          format: detail.format,
          title: detail.title,
          year: detail.year,
          releaseDate: detail.releaseDate,
          rating: detail.rating,
          ratingVotes: detail.ratingVotes,
          poster: detail.poster,
          backdrop: detail.backdrop || detail.poster,
          overview: detail.overview || '',
          genres: detail.genres,
          tmdbGenres: detail.tmdbGenres,
          runtimeMin: detail.runtimeMin || 0,
          seasonsCount: detail.seasonsCount,
          joined: detail.joined,
          episodesCount: detail.episodesCount,
          releaseStatus: detail.releaseStatus,
          studio: detail.studio || '',
          studios: detail.studios,
          libraryStatus: 'discover',
          inWatchlist: false,
          cast: detail.cast,
          seasons: detail.seasons,
          episodes: detail.episodes,
          isDetailLoaded: true,
        };
        hydratedDetailRef.current = detailHydrationKey(routeItemId, hydrated);
        setOpenedExternalItem(hydrated);
      })
      .catch(() => {
        if (cancelled) return;
        notify('Could Not Open This Title', 'Try again in a moment', 'warning');
        replaceRoute(homeRoute(features), { scrollTop: true });
      })
      .finally(() => {
        if (!cancelled) setResolvingTitleId(null);
      });

    return () => {
      cancelled = true;
    };
  }, [
    currentUser,
    canViewAdmin,
    features,
    route.kind,
    routeItemId,
    routeSeason,
    resolvedItem,
    libraryLoaded,
    downloads.isLoaded,
    loadItemDetail,
    replaceRoute,
    notify,
  ]);

  // Restore exact scroll position after Browser Back/Forward or Back from a title
  const readyForScroll =
    route.kind === 'collection'
      ? library.libraryLoaded
      : route.kind === 'title'
        ? Boolean(selectedItem)
        : route.kind === 'watch'
          ? Boolean(watchingItem)
          : true;
  useEffect(() => {
    if (!isSignedIn || !readyForScroll) return;
    const savedY = consumePendingScroll();
    if (savedY === null) return;
    return restoreScroll(savedY);
  }, [isSignedIn, route, readyForScroll, consumePendingScroll]);

  useEffect(() => {
    if (route.kind !== 'watch') setWatchInMpv(false);
    setMobileNavOpen(false);
  }, [route.kind]);

  /** From the page of a season back to its title, and from there to the collection. */
  const leaveTitle = useCallback(() => {
    if (route.kind === 'title' && route.season !== undefined) {
      goUpTo({ kind: 'title', itemId: route.itemId });
    } else {
      goBackOr(itemHome);
    }
  }, [route, goUpTo, goBackOr, itemHome]);

  // Global keyboard shortcuts (Ctrl+K, Escape)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (confirmRequest) return;
        setSearchOpen((prev) => !prev);
      } else if (e.key === 'Escape') {
        if (confirmRequest) setConfirmRequest(null);
        else if (searchOpen) setSearchOpen(false);
        else if (releaseRequest) setReleaseRequest(null);
        else if (artworkItem) setArtworkItem(null);
        else if (subtitlesRequest) setSubtitlesRequest(null);
        else if (hasEscapeHandlers() || isEditableElement(document.activeElement)) return;
        else if (watchingItem) goUpTo({ kind: 'title', itemId: watchingItem.id });
        else if (selectedItem) leaveTitle();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [
    confirmRequest,
    searchOpen,
    releaseRequest,
    artworkItem,
    subtitlesRequest,
    watchingItem,
    selectedItem,
    pushRoute,
    leaveTitle,
    goUpTo,
  ]);

  // Fetch the remaining pages once the home page has settled, so opening them is instant
  useEffect(() => {
    if (!isSignedIn) return;
    const timer = setTimeout(() => {
      const views = canViewAdmin
        ? [WatchView, SettingsView, DiscoverView, DownloadsView, SystemView, StorageSection]
        : [WatchView, SettingsView];
      void Promise.allSettled(views.map((view) => view.preload()));
    }, PRELOAD_DELAY_MS);
    return () => clearTimeout(timer);
  }, [isSignedIn, canViewAdmin]);

  const openTab = (tab: NavTab) => {
    setOpenedExternalItem(null);
    pushRoute(routeForTab(tab));
  };

  const openSettingsAt = (section: SettingsSectionId, service: ServiceId | null = null) => {
    setServiceToOpen(service);
    setOpenedExternalItem(null);
    pushRoute({ kind: 'settings', section });
  };

  const external = useExternalPlayers(
    notify,
    currentUser,
    features.subtitleLanguage.codes.join(','),
    () => openSettingsAt('desktop')
  );

  const openItem = (item: MediaItem) => {
    setOpenedExternalItem(item);
    hydratedDetailRef.current = detailHydrationKey(item.id, item);
    void library.loadItemDetail(item);
    pushRoute({ kind: 'title', itemId: item.id });
  };

  const watchItem = (
    item: MediaItem,
    epNumber?: number,
    seasonNumber?: number,
    openInMpv = false
  ) => {
    if (openInMpv && !external.requireMpv()) return;
    setWatchInMpv(
      Boolean(external.players?.mpv && (openInMpv || currentUser?.defaultPlayer === 'mpv'))
    );
    hydratedDetailRef.current = detailHydrationKey(item.id, item);
    void library.loadItemDetail(item);
    const isMovie = isMovieFormat(item.format);
    const episode = isMovie ? undefined : (epNumber ?? item.resumeEpisode);
    const season = isMovie
      ? undefined
      : (seasonNumber ?? item.resumeSeason ?? (episode !== undefined ? 1 : undefined));
    pushRoute({ kind: 'watch', itemId: item.id, season, episode });
  };

  /** Opens what a room plays. False when it is not in the library. */
  const openParty = ({ playing }: WatchParty): boolean => {
    const item = playing && items.find((i) => i.id === playing.itemId);
    if (!playing || !item) return false;
    hydratedDetailRef.current = detailHydrationKey(item.id, item);
    void library.loadItemDetail(item);
    if (route.kind !== 'watch') {
      setWatchInMpv(Boolean(external.players?.mpv && currentUser?.defaultPlayer === 'mpv'));
    }
    const next = {
      kind: 'watch' as const,
      itemId: item.id,
      season: playing.season,
      episode: playing.episode,
    };
    if (route.kind === 'watch' && route.itemId === item.id) {
      replaceRoute(next, { scrollTop: false });
    } else {
      pushRoute(next);
    }
    return true;
  };

  const joinParty = (party: WatchParty) => {
    sync.join({ name: party.name, server: party.server });
    openParty(party);
  };

  const saveRooms = (savedSyncplayRooms: SavedRoom[]) => {
    if (savedSyncplayRooms.length > MAX_SAVED_ROOMS) {
      notify(`Only ${MAX_SAVED_ROOMS} Rooms Can Be Saved`, 'Remove one first', 'warning');
      return;
    }
    void updateMyProfile({ savedSyncplayRooms });
  };

  /** A title that only Sonarr or Radarr know has a page in Discover. */
  const openUnknown =
    canViewAdmin && features.discover
      ? (mediaId: string) => pushRoute({ kind: 'title', itemId: mediaId })
      : undefined;

  /** Connects to any Syncplay room immediately, independent of what is open. */
  const joinExternalRoom = (room: ExternalRoomRequest) => {
    sync.join(room);
  };

  /** The same item with its episodes, or null when nobody knows them. */
  const loadSeasons = async (item: MediaItem): Promise<MediaItem | null> => {
    if (item.episodes?.length) return item;
    const full = { ...item, ...(await library.loadItemDetail(item)) };
    if (full.episodes?.length) return full;
    notify('Could Not Load Seasons', item.title, 'warning');
    return null;
  };

  /** Asks how to watch something again that was seen already. */
  const askRewatch = async (item: MediaItem, inMpv = false, season?: number) => {
    const full = isMovieFormat(item.format) ? item : await loadSeasons(item);
    if (full) setRewatchRequest({ item: full, inMpv, season });
  };

  /** What every watch button does: goes on, or asks when all of it was seen. */
  const watchTitle = (item: MediaItem, inMpv = false) => {
    if (inMpv && !external.requireMpv()) return;
    if (isSeen(item)) void askRewatch(item, inMpv);
    else watchItem(item, item.resumeEpisode, item.resumeSeason, inMpv);
  };

  const openReleases = async (
    item: MediaItem,
    season?: number | 'all',
    episode?: number,
    instead?: Download
  ) => {
    const full = isMovieFormat(item.format) ? item : await loadSeasons(item);
    if (!full) return;
    const folder = findSaveFolder(full, allCollections);
    setReleaseRequest({ item: { ...full, folder }, season, episode, instead });
  };

  const findItem = (download: Download) =>
    items.find((i) => isSameTitle(i, download)) ?? itemFromDownload(download);

  const downloadActions = isAdmin
    ? {
        onRetry: downloads.retry,
        onPickRelease: (d: Download) =>
          void openReleases(
            findItem(d),
            d.alsoSeasons ? 'all' : (d.season ?? undefined),
            d.episodes.length === 1 ? d.episodes[0].number : undefined,
            d
          ),
        onSearchSubtitles: downloads.searchSubtitles,
        onCancel: (d: Download) =>
          setConfirmRequest(cancelDownloadRequest(d, () => downloads.cancel(d))),
        onDismiss: downloads.dismiss,
      }
    : undefined;

  const askDeleteTitle = (item: MediaItem) =>
    setConfirmRequest(deleteTitleRequest(item, () => library.deleteTitle(item)));

  const askDeleteSeason = (item: MediaItem, seasonNum: number) =>
    setConfirmRequest(
      deleteSeasonRequest(item, seasonNum, () => library.deleteSeason(item, seasonNum))
    );

  const askToMark = (item: MediaItem, choice: MarkChoice) => {
    const isMarked = (e: EpisodeItem) => {
      const season = e.season ?? 1;
      const isChosen = choice.season === undefined ? season > 0 : season === choice.season;
      return isChosen && e.downloaded && Boolean(e.watched || e.progressPct);
    };
    const count =
      choice.watched || choice.episodes ? 0 : (item.episodes ?? []).filter(isMarked).length;
    const mark = () => void library.markWatched(item, choice);
    if (count > 1) setConfirmRequest(markNotWatchedRequest(count, mark));
    else mark();
  };

  const handleShuffle = () => {
    if (!library.libraryLoaded) {
      notify('The Library Is Still Loading', undefined, 'neutral');
      return;
    }
    const pool = items.filter(
      (i) =>
        i.libraryStatus === 'ready' && (!openedCollection || isInCollection(i, openedCollection))
    );
    const pick = pool[Math.floor(Math.random() * pool.length)];
    if (pick) openItem(pick);
    else {
      const place = openedCollection ? ` in ${openedCollection.name}` : '';
      notify(`Nothing Installed${place} Yet`, undefined, 'neutral');
    }
  };

  const handleLogin = async (username: string, password: string) => {
    canonicalizedRef.current = false;
    return login(username, password);
  };

  if (authLoading) {
    return <LoadingScreen note={isServerAnswering ? undefined : 'Yotsuba does not answer yet'} />;
  }

  if (!currentUser) {
    return (
      <>
        <LoginScreen onLogin={handleLogin} />
        <ToastStack toasts={toasts} onDismiss={dismiss} />
      </>
    );
  }

  if (needsSetup) {
    return (
      <FeaturesContext.Provider value={features}>
        <SetupScreen
          settings={general.settings}
          choices={general.choices}
          saving={general.saving}
          onLoadChoices={general.loadChoices}
          onLibrariesChanged={general.reloadLibraries}
          onServicesChanged={handleHostChanged}
          serviceHealth={system.services}
          onUpdate={general.updateSettings}
          items={items}
          accounts={accounts}
        />
        <ToastStack toasts={toasts} onDismiss={dismiss} />
      </FeaturesContext.Provider>
    );
  }

  /** The page of a season is only known with its episodes. */
  const waitingForSeason =
    route.kind === 'title' &&
    typeof route.season === 'number' &&
    Boolean(resolvedItem && !resolvedItem.isDetailLoaded && !resolvedItem.episodes);
  /** Running downloads stand above the seasons, so they come with the page. */
  const waitingForDownloads =
    route.kind === 'title' &&
    canViewAdmin &&
    features.downloads &&
    !downloads.isSettled;
  /** Discover knows little about a title. The seasons, the length and the studio come together. */
  const waitingForFacts =
    route.kind === 'title' &&
    isPatient &&
    resolvedItem?.libraryStatus === 'discover' &&
    !resolvedItem.isDetailLoaded;
  const waitingForRouteItem =
    waitingForSeason ||
    waitingForFacts ||
    waitingForDownloads ||
    (routeItemId !== null &&
    !resolvedItem &&
    (!library.libraryLoaded ||
      (routeItemId.startsWith('download-') &&
        canViewAdmin &&
        features.downloads &&
        !downloads.isLoaded) ||
      resolvingTitleId === routeItemId));

  const isDiskNearlyFull =
    storagePressureTone(system.freeSpaceGB, system.totalSpaceGB) === 'critical';

  const askToReconnectVpn = () => setConfirmRequest(reconnectVpnRequest(system.switchVpn));

  const askToChangeRole = (account: UserAccount, role: UserRole) => {
    const change = () => void changeUserRole(account.id, role);
    if (role === 'admin') setConfirmRequest(makeAdminRequest(account.displayName, change));
    else change();
  };

  const detailBackdropUrl =
    !watchingItem && selectedItem && currentUser.detailBackdrop ? selectedItem.backdrop : null;

  return (
    <FeaturesContext.Provider value={features}>
    <div className="relative min-h-screen bg-[#08080b] text-zinc-100 selection:bg-white selection:text-black">
      {detailBackdropUrl && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 z-0 h-[676px] overflow-hidden sm:h-[684px] lg:h-[calc(78vh+64px)] select-none"
        >
          <BannerImage
            key={detailBackdropUrl}
            src={detailBackdropUrl}
            skeleton={false}
            imgClassName="opacity-70 transition-opacity duration-500"
          />
          <div className="absolute inset-0 bg-gradient-to-b from-[#08080b]/40 via-[#08080b]/45 to-[#08080b]" />
          <div className="absolute inset-0 bg-gradient-to-r from-[#08080b]/80 via-[#08080b]/35 to-transparent" />
        </div>
      )}

      <Sidebar
        activeTab={activeTab}
        onSelect={openTab}
        activeDownloadsCount={downloads.downloads.filter(isOpen).length}
        stuckDownloadsCount={
          downloads.downloads.filter((d) => isOpen(d) && needsAttention(d)).length
        }
        hasNewSeasons={isAdmin && features.canDownload('tv') && listNewSeasons(items).length > 0}
        health={isDiskNearlyFull ? 'warning' : system.health.tone}
        currentUser={currentUser}
        mobileOpen={mobileNavOpen}
        onOpenMobile={() => setMobileNavOpen(true)}
        onCloseMobile={() => setMobileNavOpen(false)}
      />

      <div className="relative z-10 flex min-h-screen flex-col pl-0 sm:pl-[68px]">
        <TopBar
          activeTab={activeTab}
          currentUser={currentUser}
          onOpenSearch={() => setSearchOpen(true)}
          onShuffle={handleShuffle}
          onOpenProfileSettings={() => openSettingsAt('profile')}
          parties={parties}
          arePartiesLoaded={arePartiesLoaded}
          sync={sync}
          inPlayer={Boolean(watchingItem)}
          onJoinParty={joinParty}
          onOpenParty={(party) => {
            if (!openParty(party)) notify('This Title Is Not in the Library', undefined, 'warning');
          }}
          onJoinExternalRoom={joinExternalRoom}
          onSaveLastRoom={(lastSyncplayRoom) => void updateMyProfile({ lastSyncplayRoom })}
          onSaveRooms={saveRooms}
          onChangeChatColor={(chatColor) => void updateMyProfile({ chatColor })}
          mobileNavOpen={mobileNavOpen}
          onOpenMobileNav={() => setMobileNavOpen(true)}
          onSignOut={() => {
            clearReloadTimers();
            sync.leave();
            void signOut();
            setOpenedExternalItem(null);
            replaceRoute(homeRoute(features), { scrollTop: true });
          }}
        />

        <main className="mx-auto w-full max-w-[1620px] flex-1 px-3.5 pt-4 sm:px-7 sm:pt-6">
          <ViewBoundary
            viewKey={route.kind === 'collection' ? route.id : route.kind}
            isLoading={waitingForRouteItem}
          >
            {route.kind === 'watch' && watchingItem ? (
              <div className="flex flex-col gap-8 pb-16 max-md:gap-6">
                <WatchView
                  item={watchingItem}
                  currentUser={currentUser}
                  watchThresholds={watchThresholds}
                  initialSeason={route.season}
                  initialEpisode={route.episode}
                  onEpisodeChange={(season, episode) =>
                    replaceRoute(
                      { kind: 'watch', itemId: watchingItem.id, season, episode },
                      { scrollTop: false }
                    )
                  }
                  onBackToDetail={() => goUpTo({ kind: 'title', itemId: watchingItem.id })}
                  onWatchProgress={library.recordWatchProgress}
                  onSaveProgress={library.saveWatchProgress}
                  onOpenReleases={(it, season, ep) => void openReleases(it, season, ep)}
                  hasExternalPlayers={Boolean(external.players)}
                  startInMpv={
                    watchInMpv ||
                    Boolean(external.players?.mpv && currentUser.defaultPlayer === 'mpv')
                  }
                  onRequireMpv={external.requireMpv}
                  onLaunchExternalMpv={external.launchMpv}
                  onManageSubtitles={
                    isAdmin
                      ? (it, ep) =>
                          setSubtitlesRequest({ item: it, season: ep?.season, episode: ep?.episode })
                      : undefined
                  }
                  subtitlesVersion={subtitlesVersion}
                  onUpdateProfile={(patch) => void updateMyProfile(patch)}
                  onSaveRooms={saveRooms}
                  onNotify={notify}
                  sync={sync}
                />
                <div
                  className={
                    watchingItem.episodes || watchingItem.isDetailLoaded || isMovieFormat(watchingItem.format)
                      ? 'contents'
                      : 'hidden'
                  }
                >
                <MoreLikeThis
                  item={watchingItem}
                  allItems={items}
                  onOpenItem={openItem}
                  onWatchItem={(it) => watchTitle(it)}
                  onDownload={isAdmin ? (it) => void openReleases(it) : undefined}
                  onToggleInCatalog={
                    isAdmin ? (it) => void library.toggleInCatalog(it) : undefined
                  }
                />
                </div>
              </div>
            ) : route.kind === 'title' && selectedItem ? (
              <DetailView
                // Another season is another page
                key={route.season ?? 'title'}
                item={selectedItem}
                season={route.season}
                onOpenSeason={(it, season) => pushRoute({ kind: 'title', itemId: it.id, season })}
                allItems={items}
                isAdmin={isAdmin}
                canViewAdmin={canViewAdmin}
                downloadActions={downloadActions}
                onBack={leaveTitle}
                onOpenItem={openItem}
                onWatchItem={(it) => watchTitle(it)}
                onWatchEpisode={watchItem}
                onRewatch={(it, season, inMpv) => void askRewatch(it, inMpv, season)}
                onStopRewatch={(it) => library.changeRewatch(it, null)}
                hasExternalPlayers={Boolean(external.players)}
                aniListConnected={currentUser.anilistConnected}
                onAniListChanged={() =>
                  void library.refreshLibrary().then(() => library.loadItemDetail(selectedItem))
                }
                onNotify={notify}
                onPlayMpv={(it) => watchTitle(it, true)}
                onDeleteSeason={askDeleteSeason}
                onOpenReleases={(it, season, ep) => void openReleases(it, season, ep)}
                onOpenArtwork={isAdmin ? (it) => setArtworkItem(it) : undefined}
                onEditCollections={isAdmin ? (it) => setCollectionsItem(it) : undefined}
                onDeleteTitle={askDeleteTitle}
                onFetchSubtitles={(it, season) => setSubtitlesRequest({ item: it, season })}
                onMark={askToMark}
                onToggleInCatalog={(it) => void library.toggleInCatalog(it)}
              />
            ) : route.kind === 'collection' && openedCollection ? (
              <CategoryHome
                key={route.id}
                collection={openedCollection}
                query={route.query}
                onQueryChange={(query) =>
                  replaceRoute({ kind: 'collection', id: route.id, query })
                }
                bannerRotationSec={general.settings.bannerRotationSec}
                isAdmin={isAdmin}
                canViewAdmin={canViewAdmin}
                items={allVisibleItems
                  .filter((i) => isInCollection(i, openedCollection))
                  .map((i) => withGenresOf(i, openedCollection))}
                allItems={items}
                aniListConnected={features.anilist && currentUser.anilistConnected}
                schedule={library.schedule}
                isScheduleLoading={library.scheduleState === 'loading'}
                loading={!library.libraryLoaded}
                onOpenItem={openItem}
                onOpenUnknown={openUnknown}
                onWatchItem={(it) => watchTitle(it)}
                onMark={askToMark}
                onLeaveContinueWatching={(it) => void library.leaveContinueWatching(it)}
                onDownload={(it) => void openReleases(it)}
                onGoToDiscover={() => openTab('discover')}
                onGoToSchedule={() => openTab('schedule')}
              />
            ) : route.kind === 'discover' && canViewAdmin ? (
              <DiscoverView
                query={route.query}
                onQueryChange={(query) => replaceRoute({ kind: 'discover', query })}
                isAdmin={isAdmin}
                items={items}
                downloads={downloads.downloads}
                aniListConnected={features.anilist && currentUser.anilistConnected}
                onOpenItem={openItem}
                onWatchItem={(it) => watchTitle(it)}
                onDownload={(it) => void openReleases(it)}
                onToggleInCatalog={(it) => void library.toggleInCatalog(it)}
              />
            ) : route.kind === 'downloads' && canViewAdmin ? (
              <DownloadsView
                items={items}
                downloads={downloads.downloads}
                recent={downloads.recent}
                speedMBs={downloads.speedMBs}
                unreachable={downloads.unreachable}
                isLoaded={downloads.isLoaded}
                isServerAnswering={downloads.isServerAnswering}
                isVpnDown={system.isVpnDown}
                actions={downloadActions}
                onOpenDownload={(d) => openItem(findItem(d))}
                onOpenItem={openItem}
                onWatchItem={(it) => watchTitle(it)}
                onOpenReleases={(item, season) => void openReleases(item, season)}
                onReconnectVpn={isAdmin && system.canSwitchVpn ? askToReconnectVpn : undefined}
                isReconnectingVpn={system.busyAction === 'vpn'}
                onGoToDiscover={() => openTab('discover')}
                isAdmin={isAdmin}
              />
            ) : route.kind === 'schedule' ? (
              <ScheduleView
                events={library.schedule}
                allItems={items}
                openCollection={route.collection}
                onSelectCollection={(collection) =>
                  replaceRoute({ kind: 'schedule', collection }, { scrollTop: false })
                }
                state={library.scheduleState}
                onRetry={() => void library.refreshSchedule()}
                onOpenItem={openItem}
                onOpenUnknown={openUnknown}
              />
            ) : route.kind === 'system' && canViewAdmin ? (
              <SystemView
                isAdmin={isAdmin}
                tab={route.tab ?? 'services'}
                onSelectTab={(tab) =>
                  pushRoute(tab === 'storage' ? { kind: 'system', tab } : { kind: 'system' })
                }
                isDiskNearlyFull={isDiskNearlyFull}
                storage={
                  <StorageSection
                    isAdmin={isAdmin}
                    freeSpaceGB={system.freeSpaceGB}
                    totalSpaceGB={system.totalSpaceGB}
                    isSpaceLoading={!system.isLoaded}
                    items={items}
                    onOpenReleases={(item) => void openReleases(item)}
                    onDeleteTitle={askDeleteTitle}
                    onOpenItem={openItem}
                  />
                }
                canSwitchVpn={system.canSwitchVpn}
                services={system.services}
                expectedServices={system.expectedServices}
                isAnswering={system.isAnswering}
                health={system.health}
                seasonsMatch={system.seasonsMatch}
                busyAction={system.busyAction}
                onReconnectVpn={askToReconnectVpn}
                onScanJellyfin={system.scanJellyfin}
                onSyncProwlarr={system.syncProwlarr}
                onMatchSeasons={system.matchSeasons}
                onOpenSettings={(service) => openSettingsAt('services', service)}
              />
            ) : route.kind === 'settings' ? (
              <SettingsView
                desktopUpdate={desktopUpdate}
                externalPlayers={external.players}
                generalSettings={general.settings}
                hostChoices={general.choices}
                generalSaving={general.saving}
                onUpdateGeneral={general.updateSettings}
                onLibrariesChanged={general.reloadLibraries}
                items={items}
                onServicesChanged={handleHostChanged}
                serviceHealth={system.services}
                serviceToOpen={serviceToOpen}
                onChooseExternalPlayer={external.choose}
                onLibraryChanged={() => void library.refreshLibrary()}
                currentUser={currentUser}
                accounts={accounts}
                section={route.section}
                onSelectSection={openSettingsAt}
                onUpdateProfile={(patch) => void updateMyProfile(patch)}
                onUploadAvatar={uploadAvatar}
                onRemoveAvatar={() => void removeAvatar()}
                onChangePassword={changeMyPassword}
                onAddUser={async (username, password, displayName, role) => {
                  const user = await createUser(username, password, displayName);
                  if (user && role !== 'member') askToChangeRole(user, role);
                  return Boolean(user);
                }}
                onChangeUserRole={askToChangeRole}
                onResetUserPassword={resetUserPassword}
                onDeleteUser={(account) =>
                  setConfirmRequest(
                    deleteAccountRequest(account.displayName, () => void deleteUser(account.id))
                  )
                }
                onNotify={notify}
              />
            ) : null}
          </ViewBoundary>
        </main>
      </div>

      <ReleasePickerModal
        request={releaseRequest}
        downloads={downloads.downloads}
        freeGB={downloads.freeGB}
        onClose={() => setReleaseRequest(null)}
        onPick={(item, season, picks) => {
          const all = picks.some((p) => !p.episodes);
          const episodes = all ? null : picks.flatMap((p) => p.episodes ?? []);
          const running = listSeasonDownloads(
            downloads.downloads.filter((d) => isSameTitle(d, item)),
            season
          ).filter((d) => !episodes || episodes.some((n) => isEpisodeDownloading([d], n)));
          const start = () => {
            setReleaseRequest(null);
            void downloads.start(item, season, {
              picks: picks.map(({ release, episodes }) => ({ releaseId: release.id, episodes })),
              replacing: isReplacingRelease(item, season, episodes),
              replace: running.length > 0,
            });
          };
          const question = replaceReleaseRequest(item, season, episodes, running, start);
          if (question) setConfirmRequest(question);
          else start();
        }}
      />

      <ArtworkPickerModal
        item={artworkItem}
        onClose={() => setArtworkItem(null)}
        onApplied={(target, updated) => {
          library.patchItem(target, {
            ...(updated.poster ? { poster: updated.poster } : {}),
            ...(updated.backdrop ? { backdrop: updated.backdrop } : {}),
            ...(updated.artworkBytes !== undefined ? { artworkBytes: updated.artworkBytes } : {}),
          });
          setArtworkItem((opened) => (opened?.id === target.id ? null : opened));
          notify('Artwork Updated', target.title, 'success');
        }}
        onFailed={(target, reason) =>
          notify('Could Not Change Artwork', `${target.title}: ${reason}`, 'warning')
        }
      />

      <TitleCollectionsDialog
        item={collectionsItem}
        collections={allCollections}
        saving={general.saving}
        onSave={(collections) => void general.updateSettings({ collections })}
        onClose={() => setCollectionsItem(null)}
      />

      <SubtitlesModal
        request={subtitlesRequest}
        onClose={() => setSubtitlesRequest(null)}
        onChanged={() => setSubtitlesVersion((v) => v + 1)}
        onAskConfirm={setConfirmRequest}
        onFailed={(target, reason) =>
          notify('Could Not Change Subtitles', `${target.title}: ${reason}`, 'warning')
        }
      />

      <CommandPalette
        open={searchOpen}
        canViewAdmin={canViewAdmin}
        items={items}
        onClose={() => setSearchOpen(false)}
        onOpenItem={openItem}
      />

      <ConfirmDialog request={confirmRequest} onClose={() => setConfirmRequest(null)} />

      <RewatchDialog
        request={rewatchRequest}
        aniListSyncs={currentUser.anilistConnected && currentUser.anilistAutoSync}
        onJustPlay={({ item, inMpv, season }) =>
          watchItem(
            item,
            item.episodes?.find((e) => e.downloaded && (e.season ?? 1) === season)?.number,
            season,
            inMpv
          )
        }
        onStart={({ item, inMpv }, seasons) =>
          void library.changeRewatch(item, seasons).then((started) => {
            if (started) watchItem(started, started.resumeEpisode, started.resumeSeason, inMpv);
          })
        }
        onNotify={notify}
        onClose={() => setRewatchRequest(null)}
      />

      <UpdateDialog update={desktopUpdate} watching={route.kind === 'watch'} />

      <ToastStack toasts={toasts} onDismiss={dismiss} />
    </div>
    </FeaturesContext.Provider>
  );
}
