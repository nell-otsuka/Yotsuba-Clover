import { Search, Shuffle } from 'lucide-react';
import { NavTab, UserAccount } from '../../types';
import { AccountMenu } from './AccountMenu';

interface TopBarProps {
  activeTab: NavTab;
  currentUser: UserAccount;
  accounts: UserAccount[];
  onOpenSearch: () => void;
  onShuffle: () => void;
  onOpenProfileSettings: () => void;
  onSwitchAccount: (userId: string) => void;
  onSignOut: () => void;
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
  accounts,
  onOpenSearch,
  onShuffle,
  onOpenProfileSettings,
  onSwitchAccount,
  onSignOut,
}: TopBarProps) {
  const isAdmin = currentUser.role === 'admin';

  return (
    <header className="sticky top-0 z-[38] flex h-16 items-center justify-between gap-4 border-b border-white/[0.06] bg-[#08080b]/85 px-6 backdrop-blur-xl">
      <div className="min-w-[120px]">
        <span className="font-display text-base font-bold tracking-tight text-white">
          {TAB_TITLES[activeTab]}
        </span>
      </div>

      <div className="flex flex-1 max-w-xl items-center gap-2">
        <button
          onClick={onOpenSearch}
          className="flex h-10 flex-1 items-center justify-between rounded-xl border border-white/[0.09] bg-white/[0.04] px-3.5 text-sm text-zinc-400 transition-all hover:border-white/20 hover:bg-white/[0.07] hover:text-zinc-200"
        >
          <span className="flex items-center gap-2.5">
            <Search className="h-4 w-4 text-zinc-500" />
            <span>
              {isAdmin
                ? 'Search Anime, Movies, TV, or Discover...'
                : 'Search Anime, Movies, or TV...'}
            </span>
          </span>
          <kbd className="hidden sm:inline-flex items-center gap-0.5 rounded-md border border-white/10 bg-white/[0.06] px-1.5 py-0.5 font-mono text-[11px] text-zinc-400">
            Ctrl K
          </kbd>
        </button>
        <button
          onClick={onShuffle}
          title="Pick something random"
          className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/[0.09] bg-white/[0.04] text-zinc-300 transition-all hover:border-white/20 hover:bg-white/[0.09] hover:text-white"
        >
          <Shuffle className="h-4 w-4" />
        </button>
      </div>

      <AccountMenu
        currentUser={currentUser}
        accounts={accounts}
        onOpenProfileSettings={onOpenProfileSettings}
        onSwitchAccount={onSwitchAccount}
        onSignOut={onSignOut}
      />
    </header>
  );
}
