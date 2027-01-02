import { useEffect } from 'react';
import { Sidebar } from '../components/layout/Sidebar';
import { TopBar } from '../components/layout/TopBar';
import type { TopBarWatchPartyProps } from '../components/layout/TopBar';
import { BannerImage } from '../components/ui/BannerImage';
import { ContextMenuProvider } from '../components/ui/ContextMenu';
import { MediaMenuContext } from '../components/ui/MediaMenuContext';
import { ViewBoundary } from '../components/ui/ViewBoundary';
import type { AppController } from '../hooks/useAppController';
import { FeaturesContext } from '../hooks/useFeatures';
import type { UserAccount } from '../types';
import { isOpen, listNewSeasons, needsAttention } from '../utils/downloads';
import { AppModals } from './AppModals';
import { preloadAppViews } from './appLazyViews';
import { AppViews } from './AppViews';
import { buildMediaMenuResolver } from './mediaMenu';

const PRELOAD_DELAY_MS = 1500;

interface AppShellProps {
  controller: AppController;
  currentUser: UserAccount;
}

/** Renders the signed-in application chrome, active route view, and global overlays. */
export function AppShell({ controller, currentUser }: AppShellProps) {
  const { data, nav, modals, watch, router, detailBackdropUrl, notify } = controller;
  const { isAdmin, canViewAdmin, updateMyProfile } = data.accounts;

  // Fetch the remaining pages once the home page has settled, so opening them is instant
  useEffect(() => {
    const timer = setTimeout(() => preloadAppViews(canViewAdmin), PRELOAD_DELAY_MS);
    return () => clearTimeout(timer);
  }, [canViewAdmin]);

  const watchParty: TopBarWatchPartyProps = {
    parties: data.parties,
    arePartiesLoaded: data.arePartiesLoaded,
    sync: data.sync,
    onJoinParty: watch.joinParty,
    onOpenParty: (party) => {
      if (!watch.openParty(party)) notify('This Title Is Not in the Library', undefined, 'warning');
    },
    onJoinExternalRoom: watch.joinExternalRoom,
    onSaveLastRoom: (lastSyncplayRoom) => void updateMyProfile({ lastSyncplayRoom }),
    onSaveRooms: watch.saveRooms,
    onChangeChatColor: (chatColor) => void updateMyProfile({ chatColor }),
  };

  const activeDownloads = data.downloads.downloads.filter(isOpen);
  const routeTarget =
    'itemId' in router.route ? router.route.itemId : 'id' in router.route ? router.route.id : '';
  const menuCloseKey = `${currentUser.id}:${router.route.kind}:${routeTarget}`;
  const mediaMenu = buildMediaMenuResolver(controller);

  return (
    <FeaturesContext.Provider value={data.features}>
      <ContextMenuProvider closeKey={menuCloseKey}>
        <MediaMenuContext.Provider value={mediaMenu}>
      <div className="app-shell-root relative min-h-screen bg-obsidian text-zinc-100 selection:bg-white selection:text-black">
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
            <div className="absolute inset-0 bg-gradient-to-b from-obsidian/40 via-obsidian/45 to-obsidian" />
            <div className="absolute inset-0 bg-gradient-to-r from-obsidian/80 via-obsidian/35 to-transparent" />
          </div>
        )}

        <Sidebar
          activeTab={nav.activeTab}
          onSelect={nav.openTab}
          activeDownloadsCount={activeDownloads.length}
          stuckDownloadsCount={activeDownloads.filter(needsAttention).length}
          hasNewSeasons={
            isAdmin && data.features.canDownload('tv') && listNewSeasons(data.items).length > 0
          }
          health={controller.isDiskNearlyFull ? 'warning' : data.system.health.tone}
          currentUser={currentUser}
          mobileOpen={modals.mobileNavOpen}
          onOpenMobile={() => modals.setMobileNavOpen(true)}
          onCloseMobile={() => modals.setMobileNavOpen(false)}
        />

        <div className="relative z-10 flex min-h-screen flex-col pl-0 sm:pl-[68px]">
          <TopBar
            activeTab={nav.activeTab}
            currentUser={currentUser}
            onOpenSearch={() => modals.setSearchOpen(true)}
            onShuffle={watch.handleShuffle}
            onOpenProfileSettings={() => nav.openSettingsAt('profile')}
            onSignOut={() => {
              void controller.handleSignOut();
            }}
            watchParty={watchParty}
            mobileNavOpen={modals.mobileNavOpen}
            onOpenMobileNav={() => modals.setMobileNavOpen(true)}
          />

          <main className="mx-auto w-full max-w-[1620px] flex-1 px-3.5 pt-4 sm:px-7 sm:pt-6">
            <ViewBoundary
              viewKey={router.route.kind === 'collection' ? router.route.id : router.route.kind}
              isLoading={nav.waitingForRouteItem}
            >
              <AppViews controller={controller} currentUser={currentUser} />
            </ViewBoundary>
          </main>
        </div>

        <AppModals controller={controller} currentUser={currentUser} />
      </div>
        </MediaMenuContext.Provider>
      </ContextMenuProvider>
    </FeaturesContext.Provider>
  );
}
