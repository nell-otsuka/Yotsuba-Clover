import { useEffect, useMemo, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { playbackApi, resolvePlayableJellyfinId } from './api/playbackApi';
import { Sidebar } from './components/layout/Sidebar';
import { TopBar } from './components/layout/TopBar';
import { CommandPalette } from './components/modals/CommandPalette';
import { ReleasePickerModal } from './components/modals/ReleasePickerModal';
import { ToastStack } from './components/ui/ToastStack';
import { LoginScreen } from './features/auth/LoginScreen';
import { DetailView } from './features/detail/DetailView';
import { DiscoverView } from './features/discover/DiscoverView';
import { DownloadsView } from './features/downloads/DownloadsView';
import { CategoryHome } from './features/home/CategoryHome';
import { ScheduleView } from './features/schedule/ScheduleView';
import { SettingsSectionId, SettingsView } from './features/settings/SettingsView';
import { SystemView } from './features/system/SystemView';
import { WatchView } from './features/watch/WatchView';
import { useAccounts } from './hooks/useAccounts';
import { useLibrary } from './hooks/useLibrary';
import { useSystemState } from './hooks/useSystemState';
import { useToasts } from './hooks/useToasts';
import { CategoryTab, MediaItem, NavTab, WatchingTarget } from './types';
import { formatEpisodeCode } from './utils/format';
import { canLaunchExternalPlayers } from './utils/roles';

const isCategoryTab = (t: NavTab): t is CategoryTab =>
  t === 'anime' || t === 'movies' || t === 'tv';

export default function App() {
  const { toasts, notify, dismiss } = useToasts();
  const {
    accounts,
    publicUsers,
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
        if (searchOpen) setSearchOpen(false);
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
  }, [searchOpen, releaseModalItem, watching, selectedId]);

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

  const openItem = (item: MediaItem) => {
    setWatching(null);
    setSelectedId(item.id);
    setOpenedExternalItem(item);
    void library.loadItemDetail(item);
    window.scrollTo(0, 0);
  };

  const launchExternalMpv = (item: MediaItem, epNumber?: number, seasonNumber?: number) => {
    if (!currentUser?.mpvPath.trim()) {
      notify(
        'Set MPV Path First',
        'Configure your local mpv.exe path in Settings → Playback & Subtitles',
        'warning'
      );
      openSettingsAt('playback');
      return;
    }
    const playableId = resolvePlayableJellyfinId(item, epNumber, seasonNumber);
    if (!playableId) {
      notify('Not Installed Yet', 'Install this title first before launching MPV', 'warning');
      return;
    }
    const epTag = epNumber
      ? ` · ${formatEpisodeCode(epNumber, seasonNumber || 1, (item.seasonsCount || 1) > 1)}`
      : '';
    void playbackApi
      .launchExternalMpv({
        itemId: playableId,
        title: `${item.title}${epTag}`,
        startSec: (item.resumeMinutes || 0) * 60,
      })
      .then(() => notify('Launched External MPV', `${item.title}${epTag}`, 'success'))
      .catch((err) =>
        notify('MPV Launch Failed', err instanceof Error ? err.message : 'Check mpv.exe path', 'warning')
      );
  };

  const launchExternalSyncplay = (item: MediaItem, epNumber?: number, seasonNumber?: number) => {
    if (!currentUser?.syncplayPath.trim()) {
      notify(
        'Set Syncplay Path First',
        'Configure your local Syncplay.exe path in Settings → Playback & Subtitles',
        'warning'
      );
      openSettingsAt('playback');
      return;
    }
    const playableId = resolvePlayableJellyfinId(item, epNumber, seasonNumber);
    if (!playableId) {
      notify('Not Installed Yet', 'Install this title first before launching Syncplay', 'warning');
      return;
    }
    const epTag = epNumber
      ? ` · ${formatEpisodeCode(epNumber, seasonNumber || 1, (item.seasonsCount || 1) > 1)}`
      : '';
    void playbackApi
      .launchExternalSyncplay({ itemId: playableId })
      .then(() =>
        notify('Launched Syncplay.exe', `${item.title}${epTag} · ${currentUser.syncplayRoom}`, 'success')
      )
      .catch((err) =>
        notify(
          'Syncplay Launch Failed',
          err instanceof Error ? err.message : 'Check Syncplay.exe path',
          'warning'
        )
      );
  };

  const watchItem = (item: MediaItem, epNumber?: number, seasonNumber?: number) => {
    if (canLaunchExternalPlayers(currentUser?.role) && currentUser?.defaultPlayer === 'mpv') {
      launchExternalMpv(item, epNumber || item.resumeEpisode, seasonNumber || item.resumeSeason);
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
    return <LoginScreen publicUsers={publicUsers} onLogin={handleLogin} />;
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
          {watchingItem ? (
            <WatchView
              item={watchingItem}
              currentUser={currentUser}
              initialSeason={watching?.seasonNumber}
              initialEpisode={watching?.epNumber}
              allItems={library.items}
              onBackToDetail={() => setWatching(null)}
              onOpenItem={openItem}
              onWatchItem={watchItem}
              onDownloadSeason={library.downloadSeason}
              onLaunchExternalMpv={launchExternalMpv}
              onLaunchExternalSyncplay={launchExternalSyncplay}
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
              onPlayMpv={launchExternalMpv}
              onPlaySyncplay={launchExternalSyncplay}
              onQuickDownload={library.quickDownloadOrRequest}
              onDownloadSeason={library.downloadSeason}
              onFreeSeason={library.freeSeason}
              onOpenReleases={(it) => setReleaseModalItem(it)}
              onSwapTorrent={library.swapTorrent}
              onCancelDownload={library.cancelDownload}
              onFreeSpace={library.freeSpace}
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
              onQuickDownload={library.quickDownloadOrRequest}
              onOpenReleases={(it) => setReleaseModalItem(it)}
              onSwapTorrent={library.swapTorrent}
              onGoToDiscover={() => openTab('discover')}
              onGoToSchedule={() => openTab('schedule')}
            />
          ) : activeTab === 'discover' && canViewAdmin ? (
            <DiscoverView
              isAdmin={isAdmin}
              items={library.items}
              onOpenItem={openItem}
              onWatchItem={watchItem}
              onQuickDownload={library.quickDownloadOrRequest}
            />
          ) : activeTab === 'downloads' && canViewAdmin ? (
            <DownloadsView
              isAdmin={isAdmin}
              items={library.items}
              vpnNode={system.vpnNode}
              onOpenItem={openItem}
              onWatchItem={watchItem}
              onSwapTorrent={library.swapTorrent}
              onOpenReleases={(it) => setReleaseModalItem(it)}
              onCancelDownload={library.cancelDownload}
              onFreeSpace={library.freeSpace}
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
              services={system.services}
              freeSpaceGB={system.freeSpaceGB}
              totalSpaceGB={system.totalSpaceGB}
              readyItems={library.items.filter((i) => i.libraryStatus === 'ready')}
              onSwitchVpn={system.switchVpn}
              onScanJellyfin={system.scanJellyfin}
              onSyncProwlarr={system.syncProwlarr}
              onFreeSpace={library.freeSpace}
              onOpenItem={openItem}
            />
          ) : (
            <SettingsView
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

      <ToastStack toasts={toasts} onDismiss={dismiss} />
    </div>
  );
}
