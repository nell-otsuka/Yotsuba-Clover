import { Menu, Search, Shuffle } from 'lucide-react';
import { SyncplayController } from '../../hooks/useSyncplay';
import { useFeatures } from '../../hooks/useFeatures';
import {
  ExternalRoomRequest,
  NavTab,
  SavedRoom,
  UserAccount,
  UtilityTab,
  WatchParty,
} from '../../types';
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
  arePartiesLoaded: boolean;
  sync: SyncplayController;
  inPlayer: boolean;
  onJoinParty: (party: WatchParty) => void;
  onJoinExternalRoom: (room: ExternalRoomRequest) => void;
  onSaveLastRoom?: (roomName: string) => void;
  onSaveRooms: (rooms: SavedRoom[]) => void;
  onChangeChatColor?: (chatColor: string) => void;
  mobileNavOpen?: boolean;
  onOpenMobileNav?: () => void;
}

const TAB_TITLES: Record<UtilityTab, string> = {
  discover: 'Discover',
  downloads: 'Downloads',
  schedule: 'Schedule',
  system: 'System',
  settings: 'Settings',
};

const OR_LIST = new Intl.ListFormat('en', { type: 'disjunction' });

export function TopBar({
  activeTab,
  currentUser,
  onOpenSearch,
  onShuffle,
  onOpenProfileSettings,
  onSignOut,
  parties,
  arePartiesLoaded,
  sync,
  inPlayer,
  onJoinParty,
  onJoinExternalRoom,
  onSaveLastRoom,
  onSaveRooms,
  onChangeChatColor,
  mobileNavOpen = false,
  onOpenMobileNav,
}: TopBarProps) {
  const { discover, collections } = useFeatures();
  const title =
    collections.find((c) => c.id === activeTab)?.name ?? TAB_TITLES[activeTab as UtilityTab];
  const canViewAdmin = canViewAdminPages(currentUser.role);
  const searchable = [
    ...collections.map((c) => c.name),
    ...(canViewAdmin && discover ? ['Discover'] : []),
  ];

  return (
    <header className="app-chrome sticky top-0 z-[45] flex h-14 items-center justify-between gap-2 border-b border-white/[0.06] bg-[#08080b]/65 px-1.5 backdrop-blur-xl backdrop-saturate-150 sm:h-16 sm:gap-4 sm:px-7">
      <div className="flex min-w-0 items-center gap-0.5 sm:min-w-[100px] sm:shrink-0 sm:gap-2 lg:min-w-[120px]">
        {onOpenMobileNav && (
          <button
            type="button"
            onClick={onOpenMobileNav}
            aria-label="Open navigation menu"
            aria-expanded={mobileNavOpen}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-zinc-200 transition-colors hover:bg-white/[0.09] hover:text-white sm:hidden"
          >
            <Menu className="h-[22px] w-[22px]" />
          </button>
        )}
        <span className="truncate font-display text-lg font-bold sm:text-base tracking-tight text-white">
          {title}
        </span>
      </div>

      <div className="ml-auto flex max-w-xl shrink-0 items-center sm:ml-0 sm:min-w-0 sm:flex-1 sm:gap-2">
        <button
          onClick={onOpenSearch}
          aria-label="Search"
          className="flex h-10 min-w-0 items-center justify-center rounded-xl border border-white/[0.09] bg-white/[0.04] text-sm max-sm:h-11 max-sm:w-11 max-sm:border-transparent max-sm:bg-transparent sm:flex-1 text-zinc-300 transition-colors hover:border-white/20 hover:bg-white/[0.07] hover:text-zinc-200 sm:justify-between sm:px-3.5"
        >
          <span className="flex min-w-0 items-center gap-2.5">
            <Search className="h-4 w-4 shrink-0 text-zinc-400 max-sm:h-5 max-sm:w-5 max-sm:text-zinc-300" />
            <span className="hidden truncate sm:inline">
              Search {OR_LIST.format(searchable)}...
            </span>
          </span>
          <kbd className="hidden shrink-0 whitespace-nowrap items-center gap-0.5 rounded-md border border-white/10 bg-white/[0.06] px-1.5 py-0.5 font-mono text-[11px] text-zinc-300 lg:inline-flex">
            Ctrl K
          </kbd>
        </button>
        <button
          type="button"
          onClick={onShuffle}
          title="Surprise Me"
          aria-label="Surprise Me"
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/[0.09] bg-white/[0.04] text-zinc-300 transition-colors hover:border-white/20 hover:bg-white/[0.09] hover:text-white max-sm:h-11 max-sm:w-11 max-sm:border-transparent max-sm:bg-transparent"
        >
          <Shuffle className="h-4 w-4 max-sm:h-5 max-sm:w-5" />
        </button>
        {currentUser.syncplayEnabled && (
          <WatchPartiesMenu
            parties={parties}
            arePartiesLoaded={arePartiesLoaded}
            currentUser={currentUser}
            sync={sync}
            inPlayer={inPlayer}
            onJoin={onJoinParty}
            onJoinExternal={onJoinExternalRoom}
            onSaveLastRoom={onSaveLastRoom}
            onSaveRooms={onSaveRooms}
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
