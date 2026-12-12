import { useEffect, useMemo, useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { Sidebar } from './components/layout/Sidebar';
import { TopBar } from './components/layout/TopBar';
import { CommandPalette } from './components/modals/CommandPalette';
import { ConfirmDialog, ConfirmRequest } from './components/modals/ConfirmDialog';
import { ReleasePickerModal, ReleasePickerRequest } from './components/modals/ReleasePickerModal';
import { SeasonPickerModal } from './components/modals/SeasonPickerModal';
import { ToastStack } from './components/ui/ToastStack';
import { ViewBoundary } from './components/ui/ViewBoundary';
import { LoginScreen } from './features/auth/LoginScreen';
import { DetailView } from './features/detail/DetailView';
import { CategoryHome } from './features/home/CategoryHome';
import { ScheduleView } from './features/schedule/ScheduleView';
import type { SettingsSectionId } from './features/settings/SettingsView';
import { useAccounts } from './hooks/useAccounts';
import { useDownloads } from './hooks/useDownloads';
import { useExternalPlayers } from './hooks/useExternalPlayers';
import { useGeneralSettings } from './hooks/useGeneralSettings';
import { useLibrary } from './hooks/useLibrary';
import { useSystemState } from './hooks/useSystemState';
import { useToasts } from './hooks/useToasts';
import { CategoryTab, Download, MediaItem, NavTab, WatchingTarget } from './types';
import {
  deleteSeasonRequest,
  deleteTitleRequest,
  replaceDownloadRequest,
} from './utils/confirmations';
import {
  addDownloadingTitles,
  attachDownloads,
  isOpen,
  isSameTitle,
  itemFromDownload,
} from './utils/downloads';
import { isMovieFormat } from './utils/format';
import { groupEpisodesBySeason } from './utils/seasons';
import { lazyView } from './utils/lazyView';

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
const SystemView = lazyView(() =>
  import('./features/system/SystemView').then((m) => m.SystemView)
);

const PRELOAD_DELAY_MS = 1500;
const LIBRARY_RELOAD_MS = [3_000, 15_000, 35_000];

const isCategoryTab = (t: NavTab): t is CategoryTab =>
  t === 'anime' || t === 'movies' || t === 'tv';

export default function App() {
  const { toasts, notify, dismiss } = useToasts();
  const {
    accounts,
    currentUser,
    isAdmin,
    canViewAdmin,
    authLoading,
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

  const [activeTab, setActiveTab] = useState<NavTab>('anime');
  const [settingsSection, setSettingsSection] = useState<SettingsSectionId>('profile');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [openedExternalItem, setOpenedExternalItem] = useState<MediaItem | null>(null);
  const [watching, setWatching] = useState<WatchingTarget | null>(null);
  const [releaseRequest, setReleaseRequest] = useState<ReleasePickerRequest | null>(null);
  const [seasonPickerItem, setSeasonPickerItem] = useState<MediaItem | null>(null);
  const [confirmRequest, setConfirmRequest] = useState<ConfirmRequest | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);

  const system = useSystemState(notify, currentUser);
  const general = useGeneralSettings(currentUser, notify);
  const library = useLibrary({
    notify,
    adjustFreeSpace: system.adjustFreeSpace,
    currentUser,
    onItemMutated: (target, patch) => {
      setOpenedExternalItem((prev) =>
        prev &&
        (prev.id === target.id || (target.tmdbId > 0 && prev.tmdbId === target.tmdbId))
          ? { ...prev, ...patch }
          : prev
      );
    },
  });

  // Jellyfin needs a while to read new files, so the library is loaded a few times
  const openedItemRef = useRef<MediaItem | null>(null);
  const reloadAfterDownload = () => {
    for (const delay of LIBRARY_RELOAD_MS) {
      setTimeout(() => {
        void library.refreshSchedule();
        void library.refreshLibrary().then(() => {
          if (openedItemRef.current) void library.loadItemDetail(openedItemRef.current);
        });
      }, delay);
    }
  };

  const downloads = useDownloads({
    notify,
    currentUser,
    onFinished: reloadAfterDownload,
    onAlreadyRunning: (replace) => setConfirmRequest(replaceDownloadRequest(replace)),
  });
  const items = useMemo(
    () => attachDownloads(library.items, downloads.downloads),
    [library.items, downloads.downloads]
  );

  // Global keyboard shortcuts (Ctrl+K, Escape)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      } else if (e.key === 'Escape') {
        if (confirmRequest) setConfirmRequest(null);
        else if (searchOpen) setSearchOpen(false);
        else if (seasonPickerItem) setSeasonPickerItem(null);
        else if (releaseRequest) setReleaseRequest(null);
        else if (watching) setWatching(null);
        else if (selectedId) {
          setSelectedId(null);
          setOpenedExternalItem(null);
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [confirmRequest, searchOpen, seasonPickerItem, releaseRequest, watching, selectedId]);

  // Fetch the remaining pages once the home page has settled, so opening them is instant
  const signedIn = Boolean(currentUser);
  useEffect(() => {
    if (!signedIn) return;
    const timer = setTimeout(() => {
      const views = canViewAdmin
        ? [WatchView, SettingsView, DiscoverView, DownloadsView, SystemView]
        : [WatchView, SettingsView];
      void Promise.allSettled(views.map((view) => view.preload()));
    }, PRELOAD_DELAY_MS);
    return () => clearTimeout(timer);
  }, [signedIn, canViewAdmin]);

  // Leave admin tabs when the signed-in role cannot view them
  useEffect(() => {
    if (
      currentUser &&
      !canViewAdmin &&
      (activeTab === 'discover' || activeTab === 'downloads' || activeTab === 'system')
    ) {
      setActiveTab(currentUser.defaultTab);
    }
  }, [currentUser, canViewAdmin, activeTab]);

  const selectedItem = useMemo(() => {
    if (!selectedId) return null;
    const fromLibrary =
      items.find((i) => i.id === selectedId) ||
      (openedExternalItem && items.find((i) => isSameTitle(i, openedExternalItem)));
    if (fromLibrary) return fromLibrary;
    return openedExternalItem?.id === selectedId
      ? attachDownloads([openedExternalItem], downloads.downloads)[0]
      : null;
  }, [items, downloads.downloads, selectedId, openedExternalItem]);
  openedItemRef.current = selectedItem;

  const watchingItem = useMemo(
    () => (watching ? items.find((i) => i.id === watching.itemId) || null : null),
    [items, watching]
  );

  const openTab = (tab: NavTab) => {
    setActiveTab(tab);
    setSelectedId(null);
    setOpenedExternalItem(null);
    setWatching(null);
    window.scrollTo(0, 0);
  };

  const openSettingsAt = (sec: SettingsSectionId) => {
    setSettingsSection(sec);
    openTab('settings');
  };

  const external = useExternalPlayers(notify, currentUser, () => openSettingsAt('playback'));

  const openItem = (item: MediaItem) => {
    setWatching(null);
    setSelectedId(item.id);
    setOpenedExternalItem(item);
    void library.loadItemDetail(item);
    window.scrollTo(0, 0);
  };

  const watchItem = (item: MediaItem, epNumber?: number, seasonNumber?: number) => {
    if (external.players?.mpv && currentUser?.defaultPlayer === 'mpv') {
      external.launchMpv(item, epNumber || item.resumeEpisode, seasonNumber || item.resumeSeason);
      return;
    }
    setSelectedId(item.id);
    void library.loadItemDetail(item);
    setWatching({
      itemId: item.id,
      epNumber: epNumber || item.resumeEpisode,
      seasonNumber: seasonNumber || item.resumeSeason || 1,
    });
    window.scrollTo(0, 0);
  };

  /** The same item with its episodes, or null when nobody knows them. */
  const loadSeasons = async (item: MediaItem): Promise<MediaItem | null> => {
    if (item.episodes?.length) return item;
    const full = { ...item, ...(await library.loadItemDetail(item)) };
    if (full.episodes?.length) return full;
    notify('Could Not Load Seasons', item.title, 'warning');
    return null;
  };

  const startDownload = async (item: MediaItem) => {
    if (isMovieFormat(item.format)) {
      await downloads.start(item, null);
      return;
    }
    const full = await loadSeasons(item);
    if (!full) return;
    const seasons = groupEpisodesBySeason(full.episodes);
    if (seasons.length === 1) await downloads.start(full, seasons[0].seasonNum);
    else setSeasonPickerItem(full);
  };

  const openReleases = async (item: MediaItem, season?: number) => {
    const full = isMovieFormat(item.format) ? item : await loadSeasons(item);
    if (full) setReleaseRequest({ item: full, season });
  };

  const findItem = (download: Download) =>
    items.find((i) => isSameTitle(i, download)) ?? itemFromDownload(download);

  const downloadActions = isAdmin
    ? {
        onRetry: downloads.retry,
        onTryAnotherRelease: downloads.tryAnotherRelease,
        onPickRelease: (d: Download) => void openReleases(findItem(d), d.season ?? undefined),
        onSearchSubtitles: downloads.searchSubtitles,
        onCancel: downloads.cancel,
        onDismiss: downloads.dismiss,
      }
    : undefined;

  const downloadSeason = (item: MediaItem, season: number) => void downloads.start(item, season);

  const askDeleteTitle = (item: MediaItem) =>
    setConfirmRequest(deleteTitleRequest(item, () => library.deleteTitle(item)));

  const askDeleteSeason = (item: MediaItem, seasonNum: number) =>
    setConfirmRequest(
      deleteSeasonRequest(item, seasonNum, () => library.deleteSeason(item, seasonNum))
    );

  const handleShuffle = () => {
    const visible = canViewAdmin
      ? items
      : items.filter((i) => i.libraryStatus !== 'discover');
    const pool = isCategoryTab(activeTab)
      ? visible.filter((i) => i.category === activeTab)
      : visible;
    const pick = pool[Math.floor(Math.random() * pool.length)];
    if (pick) {
      openItem(pick);
    }
  };

  const handleLogin = async (username: string, password: string) => {
    const acc = await login(username, password);
    setSelectedId(null);
    setWatching(null);
    setActiveTab(acc.defaultTab);
    return acc;
  };

  if (authLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#08080b] text-zinc-400">
        <Loader2 className="h-6 w-6 animate-spin" />
      </div>
    );
  }

  if (!currentUser) {
    return <LoginScreen onLogin={handleLogin} />;
  }

  const detailBackdropUrl =
    !watchingItem && selectedItem && currentUser.detailBackdrop ? selectedItem.backdrop : null;

  return (
    <div className="relative min-h-screen bg-[#08080b] text-zinc-100 selection:bg-white selection:text-black">
      {detailBackdropUrl && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-x-0 top-0 z-0 h-[620px] overflow-hidden select-none"
        >
          <img
            key={detailBackdropUrl}
            src={detailBackdropUrl}
            alt=""
            className="h-full w-full scale-105 object-cover object-center opacity-55 blur-[6px] saturate-110 transition-opacity duration-500"
          />
          <div className="absolute inset-0 bg-gradient-to-b from-[#08080b]/25 via-[#08080b]/45 to-[#08080b]" />
          <div className="absolute inset-0 bg-gradient-to-r from-[#08080b]/65 via-[#08080b]/20 to-transparent" />
        </div>
      )}

      <Sidebar
        activeTab={activeTab}
        onSelect={openTab}
        activeDownloadsCount={downloads.downloads.filter(isOpen).length}
        allHealthy={system.allHealthy}
        currentUser={currentUser}
      />

      <div className="relative z-10 flex min-h-screen flex-col pl-[68px]">
        <TopBar
          activeTab={activeTab}
          currentUser={currentUser}
          onOpenSearch={() => setSearchOpen(true)}
          onShuffle={handleShuffle}
          onOpenProfileSettings={() => openSettingsAt('profile')}
          onSignOut={() => {
            void signOut();
            setSelectedId(null);
            setWatching(null);
          }}
        />

        <main className="mx-auto w-full max-w-[1620px] flex-1 px-5 pt-6 sm:px-7">
          <ViewBoundary viewKey={watchingItem ? 'watch' : selectedItem ? 'detail' : activeTab}>
            {watchingItem ? (
              <WatchView
                item={watchingItem}
                currentUser={currentUser}
                initialSeason={watching?.seasonNumber}
                initialEpisode={watching?.epNumber}
                onBackToDetail={() => setWatching(null)}
                onWatchProgress={(it, update) => {
                  library.recordWatchProgress(it, update);
                  window.setTimeout(() => void library.refreshLibrary(), 600);
                }}
                onDownloadSeason={downloadSeason}
                hasExternalPlayers={Boolean(external.players)}
                onLaunchExternalMpv={external.launchMpv}
                onLaunchExternalSyncplay={external.launchSyncplay}
                onFetchSubtitles={library.fetchSubtitles}
                onNotify={notify}
              />
            ) : selectedItem ? (
              <DetailView
                item={selectedItem}
                allItems={items}
                isAdmin={isAdmin}
                canViewAdmin={canViewAdmin}
                downloadActions={downloadActions}
                syncplayEnabled={currentUser.syncplayEnabled}
                onBack={() => {
                  setSelectedId(null);
                  setOpenedExternalItem(null);
                }}
                onOpenItem={openItem}
                onWatchNow={watchItem}
                hasExternalPlayers={Boolean(external.players)}
                onPlayMpv={external.launchMpv}
                onPlaySyncplay={external.launchSyncplay}
                onQuickDownload={(it) => void startDownload(it)}
                onDownloadSeason={downloadSeason}
                onDeleteSeason={askDeleteSeason}
                onOpenReleases={(it, season) => void openReleases(it, season)}
                onDeleteTitle={askDeleteTitle}
                onFetchSubtitles={library.fetchSubtitles}
                onToggleInCatalog={(it) => void library.toggleInCatalog(it)}
              />
            ) : isCategoryTab(activeTab) ? (
              <CategoryHome
                category={activeTab}
                bannerRotationSec={general.settings.bannerRotationSec}
                isAdmin={isAdmin}
                canViewAdmin={canViewAdmin}
                items={addDownloadingTitles(items, downloads.downloads).filter(
                  (i) => i.category === activeTab
                )}
                allItems={items}
                schedule={library.schedule}
                onOpenItem={openItem}
                onWatchItem={watchItem}
                onQuickDownload={(it) => void startDownload(it)}
                onOpenReleases={(it) => void openReleases(it)}
                onGoToDiscover={() => openTab('discover')}
                onGoToSchedule={() => openTab('schedule')}
              />
            ) : activeTab === 'discover' && canViewAdmin ? (
              <DiscoverView
                isAdmin={isAdmin}
                items={items}
                downloads={downloads.downloads}
                onOpenItem={openItem}
                onWatchItem={watchItem}
                onQuickDownload={(it) => void startDownload(it)}
              />
            ) : activeTab === 'downloads' && canViewAdmin ? (
              <DownloadsView
                items={items}
                downloads={downloads.downloads}
                recent={downloads.recent}
                speedMBs={downloads.speedMBs}
                freeGB={downloads.freeGB}
                unreachable={downloads.unreachable}
                isLoaded={downloads.isLoaded}
                isServerAnswering={downloads.isServerAnswering}
                hasVpnProblem={system.vpnStatus === 'warning'}
                actions={downloadActions}
                onOpenDownload={(d) => openItem(findItem(d))}
                onOpenItem={openItem}
                onWatchItem={watchItem}
                onSwitchVpn={isAdmin && system.canSwitchVpn ? system.switchVpn : undefined}
              />
            ) : activeTab === 'schedule' ? (
              <ScheduleView
                events={library.schedule}
                allItems={items}
                isAdmin={isAdmin}
                onToggleMonitor={library.toggleScheduleMonitor}
                onOpenItem={openItem}
              />
            ) : activeTab === 'system' && canViewAdmin ? (
              <SystemView
                isAdmin={isAdmin}
                canSwitchVpn={system.canSwitchVpn}
                services={system.services}
                seasonsMatch={system.seasonsMatch}
                freeSpaceGB={system.freeSpaceGB}
                totalSpaceGB={system.totalSpaceGB}
                readyItems={items.filter((i) => i.libraryStatus === 'ready')}
                onSwitchVpn={system.switchVpn}
                onScanJellyfin={system.scanJellyfin}
                onSyncProwlarr={system.syncProwlarr}
                onMatchSeasons={system.matchSeasons}
                onDeleteTitle={askDeleteTitle}
                onOpenItem={openItem}
              />
            ) : (
              <SettingsView
                externalPlayers={external.players}
                generalSettings={general.settings}
                generalSaving={general.saving}
                onUpdateBannerRotation={(sec) => void general.updateBannerRotation(sec)}
                onChooseExternalPlayer={external.choose}
                currentUser={currentUser}
                accounts={accounts}
                initialSection={settingsSection}
                onUpdateProfile={(patch) => void updateMyProfile(patch)}
                onUploadAvatar={(dataUrl) => void uploadAvatar(dataUrl)}
                onRemoveAvatar={() => void removeAvatar()}
                onChangePassword={changeMyPassword}
                onAddUser={(u, pw, dn) => void createUser(u, pw, dn)}
                onChangeUserRole={(id, role) => void changeUserRole(id, role)}
                onResetUserPassword={resetUserPassword}
                onDeleteUser={(id) => void deleteUser(id)}
                onNotify={notify}
              />
            )}
          </ViewBoundary>
        </main>
      </div>

      <ReleasePickerModal
        request={releaseRequest}
        downloads={downloads.downloads}
        freeGB={downloads.freeGB}
        onClose={() => setReleaseRequest(null)}
        onPick={(item, season, release) => {
          setReleaseRequest(null);
          void downloads.start(item, season, { releaseId: release.id });
        }}
      />

      <CommandPalette
        open={searchOpen}
        isAdmin={isAdmin}
        canViewAdmin={canViewAdmin}
        items={items}
        onClose={() => setSearchOpen(false)}
        onOpenItem={openItem}
        onSwitchVpn={system.switchVpn}
        onScanJellyfin={system.scanJellyfin}
        onGoToDownloads={() => openTab('downloads')}
      />

      <SeasonPickerModal
        item={seasonPickerItem}
        onClose={() => setSeasonPickerItem(null)}
        onDownload={(item, seasons) => {
          for (const season of seasons) void downloads.start(item, season);
        }}
      />

      <ConfirmDialog request={confirmRequest} onClose={() => setConfirmRequest(null)} />

      <ToastStack toasts={toasts} onDismiss={dismiss} />
    </div>
  );
}
