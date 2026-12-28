import type { Dispatch, MutableRefObject, SetStateAction } from 'react';
import { useEffect, useMemo, useRef } from 'react';
import type { MediaItem, UserAccount } from '../types';
import { addDownloadingTitles, attachDownloads, isSameTitle } from '../utils/downloads';
import type { Features } from '../utils/features';
import { readFeatures } from '../utils/features';
import { isMovieFormat } from '../utils/format';
import type { AppRoute } from '../utils/routes';
import { useAccounts } from './useAccounts';
import { useAppSyncplayPopout } from './useAppSyncplayPopout';
import { useDownloads } from './useDownloads';
import { useGeneralSettings } from './useGeneralSettings';
import { useLibrary } from './useLibrary';
import { useSyncplay } from './useSyncplay';
import { useSystemState } from './useSystemState';
import type { NotifyFn } from './useToasts';
import { useWatchParties } from './useWatchParties';

const LIBRARY_RELOAD_MS = [3_000, 15_000, 35_000];

function clearTimerSet(timers: Set<ReturnType<typeof setTimeout>>) {
  for (const timer of timers) {
    clearTimeout(timer);
  }
  timers.clear();
}

function useReloadTimers(currentUser: UserAccount | null) {
  const timersRef = useRef<Set<ReturnType<typeof setTimeout>>>(new Set());

  useEffect(() => {
    const timers = timersRef.current;
    return () => clearTimerSet(timers);
  }, []);

  useEffect(() => {
    if (!currentUser) clearTimerSet(timersRef.current);
  }, [currentUser]);

  return {
    timersRef,
    clearReloadTimers: () => clearTimerSet(timersRef.current),
  };
}

function useAppSyncState(
  currentUser: UserAccount | null,
  notify: NotifyFn,
  updateMyProfile: (patch: Partial<UserAccount>) => Promise<unknown>
) {
  const { parties, isLoaded: arePartiesLoaded } = useWatchParties(
    Boolean(currentUser?.syncplayEnabled)
  );
  const sync = useSyncplay({ currentUser, notify });
  useAppSyncplayPopout(sync, currentUser, (chatColor) => void updateMyProfile({ chatColor }));
  return { parties, arePartiesLoaded, sync };
}

function useReloadAfterDownload(
  currentUser: UserAccount | null,
  system: ReturnType<typeof useSystemState>,
  library: ReturnType<typeof useLibrary>,
  openedItemRef: MutableRefObject<MediaItem | null>
) {
  const { timersRef, clearReloadTimers } = useReloadTimers(currentUser);
  const reloadAfterDownload = () => {
    void system.refreshSystem();
    for (const delay of LIBRARY_RELOAD_MS) {
      const timer = setTimeout(() => {
        timersRef.current.delete(timer);
        void system.refreshSystem();
        void library.refreshSchedule();
        void library.refreshLibrary().then((freshItems) => {
          const opened = openedItemRef.current;
          if (!opened) return;
          const match = freshItems?.find((m) => m.id === opened.id || isSameTitle(m, opened)) || opened;
          void library.loadItemDetail(match);
        });
      }, delay);
      timersRef.current.add(timer);
    }
  };
  return { clearReloadTimers, reloadAfterDownload };
}

function patchExternalIfSame(
  prev: MediaItem | null,
  target: { id: string; tmdbId: number; mediaType: 'movie' | 'tv' },
  patch: Partial<MediaItem>
): MediaItem | null {
  if (!prev) return prev;
  const sameId = prev.id === target.id;
  const sameTmdb =
    target.tmdbId > 0 &&
    prev.tmdbId === target.tmdbId &&
    (isMovieFormat(prev.format) ? 'movie' : 'tv') === target.mediaType;
  return sameId || sameTmdb ? { ...prev, ...patch } : prev;
}

interface UseLibraryAndDownloadsArgs {
  accounts: ReturnType<typeof useAccounts>;
  features: Features;
  routeKind: AppRoute['kind'];
  hasCollectionsItem: boolean;
  notify: NotifyFn;
  setOpenedExternalItem: Dispatch<SetStateAction<MediaItem | null>>;
  openedItemRef: MutableRefObject<MediaItem | null>;
}

function useLibraryAndDownloads(args: UseLibraryAndDownloadsArgs) {
  const { accounts, features, routeKind, hasCollectionsItem, notify, setOpenedExternalItem } = args;
  const refreshLibraryRef = useRef<(() => Promise<MediaItem[] | null>) | null>(null);
  const system = useSystemState(notify, accounts.currentUser, () => void refreshLibraryRef.current?.());

  const handleHostChanged = () => {
    void accounts.refreshHost().catch(() => {});
    void refreshLibraryRef.current?.();
    void system.refreshSystem();
  };

  const general = useGeneralSettings(accounts.currentUser, notify, handleHostChanged);
  const { reload: reloadSettings } = general;
  const isSignedIn = Boolean(accounts.currentUser);
  const showsSettings = routeKind === 'settings' || hasCollectionsItem;
  useEffect(() => {
    if (isSignedIn && showsSettings) void reloadSettings();
  }, [isSignedIn, showsSettings, reloadSettings]);

  const library = useLibrary({
    notify,
    onRefreshSystem: () => void system.refreshSystem(),
    currentUser: accounts.currentUser,
    watchThresholds: accounts.watchThresholds,
    categories: accounts.host.categories,
    onItemMutated: (target, patch) =>
      setOpenedExternalItem((prev) => patchExternalIfSame(prev, target, patch)),
  });
  refreshLibraryRef.current = library.refreshLibrary;

  const { clearReloadTimers, reloadAfterDownload } = useReloadAfterDownload(
    accounts.currentUser,
    system,
    library,
    args.openedItemRef
  );

  const downloads = useDownloads({
    notify,
    canView: accounts.canViewAdmin && features.downloads,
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

  return {
    system,
    general,
    library,
    downloads,
    items,
    allVisibleItems,
    handleHostChanged,
    clearReloadTimers,
  };
}

interface UseAppDataArgs {
  notify: NotifyFn;
  routeKind: AppRoute['kind'];
  hasCollectionsItem: boolean;
  setOpenedExternalItem: Dispatch<SetStateAction<MediaItem | null>>;
  openedItemRef: MutableRefObject<MediaItem | null>;
}

/** Composes account, feature flags, Syncplay, system, settings, library, and download state. */
export function useAppData(args: UseAppDataArgs) {
  const accounts = useAccounts(args.notify);
  const features = useMemo(() => {
    const found = readFeatures(accounts.host);
    // Seerr knows the dates of library titles, also without Sonarr and Radarr
    return { ...found, schedule: found.schedule || found.discover };
  }, [accounts.host]);
  const syncState = useAppSyncState(accounts.currentUser, args.notify, accounts.updateMyProfile);
  const media = useLibraryAndDownloads({
    accounts,
    features,
    routeKind: args.routeKind,
    hasCollectionsItem: args.hasCollectionsItem,
    notify: args.notify,
    setOpenedExternalItem: args.setOpenedExternalItem,
    openedItemRef: args.openedItemRef,
  });
  const allCollections = media.general.settings.collections ?? features.collections;

  return {
    accounts,
    features,
    allCollections,
    ...syncState,
    ...media,
  };
}

export type AppDataState = ReturnType<typeof useAppData>;
