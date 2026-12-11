import { useEffect, useMemo, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { Sidebar } from './components/layout/Sidebar';
import { TopBar } from './components/layout/TopBar';
import { CommandPalette } from './components/modals/CommandPalette';
import { ConfirmDialog, ConfirmRequest } from './components/modals/ConfirmDialog';
import { ReleasePickerModal } from './components/modals/ReleasePickerModal';
import { SeasonPickerModal } from './components/modals/SeasonPickerModal';
import { ToastStack } from './components/ui/ToastStack';
import { ViewBoundary } from './components/ui/ViewBoundary';
import { LoginScreen } from './features/auth/LoginScreen';
import { DetailView } from './features/detail/DetailView';
import { CategoryHome } from './features/home/CategoryHome';
import { ScheduleView } from './features/schedule/ScheduleView';
import type { SettingsSectionId } from './features/settings/SettingsView';
import { useAccounts } from './hooks/useAccounts';
import { useExternalPlayers } from './hooks/useExternalPlayers';
import { useLibrary } from './hooks/useLibrary';
import { useSystemState } from './hooks/useSystemState';
import { useToasts } from './hooks/useToasts';
import { CategoryTab, MediaItem, NavTab, WatchingTarget } from './types';
import { groupEpisodesBySeason } from './utils/seasons';
import { deleteSeasonRequest, deleteTitleRequest } from './utils/confirmations';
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
  const [releaseModalItem, setReleaseModalItem] = useState<MediaItem | null>(null);
  const [seasonPickerItem, setSeasonPickerItem] = useState<MediaItem | null>(null);
  const [confirmRequest, setConfirmRequest] = useState<ConfirmRequest | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);

  const system = useSystemState(notify, currentUser);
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
        else if (releaseModalItem) setReleaseModalItem(null);
        else if (watching) setWatching(null);
        else if (selectedId) {
          setSelectedId(null);
          setOpenedExternalItem(null);
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [confirmRequest, searchOpen, seasonPickerItem, releaseModalItem, watching, selectedId]);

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
      library.items.find((i) => i.id === selectedId) ||
      (openedExternalItem && openedExternalItem.tmdbId > 0
        ? library.items.find(
            (i) => i.tmdbId === openedExternalItem.tmdbId && i.format === openedExternalItem.format
          )
        : undefined);
    if (fromLibrary) return fromLibrary;
    return openedExternalItem && openedExternalItem.id === selectedId ? openedExternalItem : null;
  }, [library.items, selectedId, openedExternalItem]);

  const watchingItem = useMemo(
    () => (watching ? library.items.find((i) => i.id === watching.itemId) || null : null),
    [library.items, watching]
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

  const startDownload = async (item: MediaItem) => {
    if (item.format === 'movie' || item.format === 'anime-movie') {
      library.downloadMovie(item);
      return;
    }
    const full = { ...item, ...(await library.loadItemDetail(item)) };
    const seasons = groupEpisodesBySeason(full.episodes);
    if (seasons.length === 0) notify('Could Not Load Seasons', item.title, 'warning');
    else if (seasons.length === 1) library.downloadSeasons(full, [seasons[0].seasonNum]);
    else setSeasonPickerItem(full);
  };

  const downloadSeason = (item: MediaItem, season: number) =>
    library.downloadSeasons(item, [season]);

  const askDeleteTitle = (item: MediaItem) =>
    setConfirmRequest(deleteTitleRequest(item, () => library.deleteTitle(item)));

  const askDeleteSeason = (item: MediaItem, seasonNum: number) =>
    setConfirmRequest(
      deleteSeasonRequest(item, seasonNum, () => library.deleteSeason(item, seasonNum))
    );

  const handleShuffle = () => {
    const visible = canViewAdmin
      ? library.items
      : library.items.filter((i) => i.libraryStatus !== 'discover');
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
        activeDownloadsCount={library.activeDownloadsCount}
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
                allItems={library.items}
                isAdmin={isAdmin}
                canViewAdmin={canViewAdmin}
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
                onOpenReleases={(it) => setReleaseModalItem(it)}
                onTryAnotherRelease={library.tryAnotherRelease}
                onCancelDownload={library.cancelDownload}
                onDeleteTitle={askDeleteTitle}
                onFetchSubtitles={library.fetchSubtitles}
                onToggleInCatalog={(it) => void library.toggleInCatalog(it)}
              />
            ) : isCategoryTab(activeTab) ? (
              <CategoryHome
                category={activeTab}
                isAdmin={isAdmin}
                canViewAdmin={canViewAdmin}
                items={library.items.filter((i) => i.category === activeTab)}
                allItems={library.items}
                schedule={library.schedule}
                onOpenItem={openItem}
                onWatchItem={watchItem}
                onQuickDownload={(it) => void startDownload(it)}
                onOpenReleases={(it) => setReleaseModalItem(it)}
                onTryAnotherRelease={library.tryAnotherRelease}
                onGoToDiscover={() => openTab('discover')}
                onGoToSchedule={() => openTab('schedule')}
              />
            ) : activeTab === 'discover' && canViewAdmin ? (
              <DiscoverView
                isAdmin={isAdmin}
                items={library.items}
                onOpenItem={openItem}
                onWatchItem={watchItem}
                onQuickDownload={(it) => void startDownload(it)}
              />
            ) : activeTab === 'downloads' && canViewAdmin ? (
              <DownloadsView
                isAdmin={isAdmin}
                items={library.items}
                vpnNode={system.vpnNode}
                vpnStatus={system.vpnStatus}
                canSwitchVpn={system.canSwitchVpn}
                onOpenItem={openItem}
                onWatchItem={watchItem}
                onTryAnotherRelease={library.tryAnotherRelease}
                onOpenReleases={(it) => setReleaseModalItem(it)}
                onCancelDownload={library.cancelDownload}
                onDeleteTitle={askDeleteTitle}
                onSwitchVpn={system.switchVpn}
              />
            ) : activeTab === 'schedule' ? (
              <ScheduleView
                events={library.schedule}
                allItems={library.items}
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
                readyItems={library.items.filter((i) => i.libraryStatus === 'ready')}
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
        item={releaseModalItem}
        onClose={() => setReleaseModalItem(null)}
        onSelectRelease={(it, rel) => {
          library.startReleaseDownload(it, rel);
          setReleaseModalItem(null);
        }}
      />

      <CommandPalette
        open={searchOpen}
        isAdmin={isAdmin}
        canViewAdmin={canViewAdmin}
        items={library.items}
        onClose={() => setSearchOpen(false)}
        onOpenItem={openItem}
        onSwitchVpn={system.switchVpn}
        onScanJellyfin={system.scanJellyfin}
        onGoToDownloads={() => openTab('downloads')}
      />

      <SeasonPickerModal
        item={seasonPickerItem}
        onClose={() => setSeasonPickerItem(null)}
        onDownload={library.downloadSeasons}
      />

      <ConfirmDialog request={confirmRequest} onClose={() => setConfirmRequest(null)} />

      <ToastStack toasts={toasts} onDismiss={dismiss} />
    </div>
  );
}
