import { Menu, Search, Shuffle } from 'lucide-react';
import { SyncplayController } from '../../hooks/useSyncplay';
import { ExternalRoomRequest, NavTab, UserAccount, WatchParty } from '../../types';
import { canViewAdminPages } from '../../utils/roles';
import { AccountMenu } from './AccountMenu';
import { WatchPartiesMenu } from './WatchPartiesMenu';

interface TopBarProps {
  activeTab: NavTab;
  currentUser: UserAccount;
  onOpenSearch: () => void;
  onShuffle: () => void;
  onOpenProfileSettings: () => void;
  onSignOut: () => void;
  parties: WatchParty[];
  sync: SyncplayController;
  inPlayer: boolean;
  onJoinParty: (party: WatchParty) => void;
  onJoinExternalRoom: (room: ExternalRoomRequest) => void;
  onSaveLastRoom?: (roomName: string) => void;
  onChangeChatColor?: (chatColor: string) => void;
  mobileNavOpen?: boolean;
  onOpenMobileNav?: () => void;
}

const TAB_TITLES: Record<NavTab, string> = {
  anime: 'Anime',
  movies: 'Movies',
  tv: 'TV Shows',
  discover: 'Discover',
  downloads: 'Downloads',
  schedule: 'Schedule',
  system: 'System',
  settings: 'Settings',
};

export function TopBar({
  activeTab,
  currentUser,
  onOpenSearch,
  onShuffle,
  onOpenProfileSettings,
  onSignOut,
  parties,
  sync,
  inPlayer,
  onJoinParty,
  onJoinExternalRoom,
  onSaveLastRoom,
  onChangeChatColor,
  mobileNavOpen = false,
  onOpenMobileNav,
}: TopBarProps) {
  const canViewAdmin = canViewAdminPages(currentUser.role);

  return (
    <header className="app-chrome sticky top-0 z-[45] flex h-16 items-center justify-between gap-2 border-b border-white/[0.06] bg-[#08080b]/85 px-3 backdrop-blur-xl sm:gap-4 sm:px-6">
      <div className="flex min-w-0 shrink-0 items-center gap-2 sm:min-w-[100px] lg:min-w-[120px]">
        {onOpenMobileNav && (
          <button
            type="button"
            onClick={onOpenMobileNav}
            aria-label="Open navigation menu"
            aria-expanded={mobileNavOpen}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/[0.09] bg-white/[0.04] text-zinc-200 transition-colors hover:border-white/20 hover:bg-white/[0.09] hover:text-white sm:hidden"
          >
            <Menu className="h-[18px] w-[18px]" />
          </button>
        )}
        <span className="truncate font-display text-base font-bold tracking-tight text-white">
          {TAB_TITLES[activeTab]}
        </span>
      </div>

      <div className="flex min-w-0 flex-1 max-w-xl items-center gap-1.5 sm:gap-2">
        <button
          onClick={onOpenSearch}
          aria-label="Search"
          className="flex h-10 min-w-0 flex-1 items-center justify-center rounded-xl border border-white/[0.09] bg-white/[0.04] px-2.5 text-sm text-zinc-400 transition-colors hover:border-white/20 hover:bg-white/[0.07] hover:text-zinc-200 sm:justify-between sm:px-3.5"
        >
          <span className="flex min-w-0 items-center gap-2.5">
            <Search className="h-4 w-4 shrink-0 text-zinc-500" />
            <span className="hidden truncate sm:inline">
              {canViewAdmin
                ? 'Search Anime, Movies, TV, or Discover...'
                : 'Search Anime, Movies, or TV...'}
            </span>
          </span>
          <kbd className="hidden shrink-0 whitespace-nowrap items-center gap-0.5 rounded-md border border-white/10 bg-white/[0.06] px-1.5 py-0.5 font-mono text-[11px] text-zinc-400 lg:inline-flex">
            Ctrl K
          </kbd>
        </button>
        <button
          type="button"
          onClick={onShuffle}
          title="Pick something random"
          aria-label="Surprise me"
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/[0.09] bg-white/[0.04] text-zinc-300 transition-colors hover:border-white/20 hover:bg-white/[0.09] hover:text-white"
        >
          <Shuffle className="h-4 w-4" />
        </button>
        {currentUser.syncplayEnabled && (
          <WatchPartiesMenu
            parties={parties}
            currentUser={currentUser}
            sync={sync}
            inPlayer={inPlayer}
            onJoin={onJoinParty}
            onJoinExternal={onJoinExternalRoom}
            onSaveLastRoom={onSaveLastRoom}
            onChangeChatColor={onChangeChatColor}
          />
        )}
      </div>

      <AccountMenu
        currentUser={currentUser}
        onOpenProfileSettings={onOpenProfileSettings}
        onSignOut={onSignOut}
      />
    </header>
  );
}
