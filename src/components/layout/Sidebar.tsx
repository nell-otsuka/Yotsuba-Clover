import {
  Sparkles,
  Film,
  Tv,
  Compass,
  Download,
  Calendar,
  Activity,
  Settings,
} from 'lucide-react';
import { NavTab, UserAccount } from '../../types';
import { canViewAdminPages } from '../../utils/roles';
import { BrandIcon } from '../ui/BrandIcon';

interface SidebarProps {
  activeTab: NavTab;
  onSelect: (tab: NavTab) => void;
  activeDownloadsCount: number;
  allHealthy: boolean | null;
  currentUser: UserAccount;
}

const PRIMARY_TABS: { id: NavTab; label: string; icon: typeof Sparkles }[] = [
  { id: 'anime', label: 'Anime', icon: Sparkles },
  { id: 'movies', label: 'Movies', icon: Film },
  { id: 'tv', label: 'TV Shows', icon: Tv },
];

const UTILITY_TABS: {
  id: NavTab;
  label: string;
  icon: typeof Compass;
  adminOnly?: boolean;
}[] = [
  { id: 'schedule', label: 'Schedule', icon: Calendar },
  { id: 'discover', label: 'Discover', icon: Compass, adminOnly: true },
  { id: 'downloads', label: 'Downloads', icon: Download, adminOnly: true },
  { id: 'system', label: 'System', icon: Activity, adminOnly: true },
];

export function Sidebar({
  activeTab,
  onSelect,
  activeDownloadsCount,
  allHealthy,
  currentUser,
}: SidebarProps) {
  const canViewAdmin = canViewAdminPages(currentUser.role);
  const visibleUtilityTabs = UTILITY_TABS.filter((t) => !t.adminOnly || canViewAdmin);
  const settingsActive = activeTab === 'settings';

  return (
    <aside className="app-chrome group fixed left-0 top-0 bottom-0 z-40 flex w-[68px] hover:w-52 has-[:focus-visible]:w-52 flex-col justify-between border-r border-white/[0.07] bg-[#08080b]/95 backdrop-blur-xl transition-[width] duration-200 ease-out">
      <nav aria-label="Main navigation" className="flex flex-1 flex-col justify-between">
        <div className="flex flex-col gap-2 px-2.5 pt-4">
          <button
            type="button"
            onClick={() => onSelect('anime')}
            className="mb-3 flex h-10 w-full items-center overflow-hidden rounded-xl text-left transition-colors hover:bg-white/[0.05]"
          >
            <div className="flex h-10 w-[47px] shrink-0 items-center justify-center">
              <BrandIcon className="text-accent h-[22px] w-[22px]" />
            </div>
            <span className="whitespace-nowrap pr-3 font-display text-sm font-bold tracking-tight text-white opacity-0 transition-opacity duration-150 group-hover:opacity-100 group-has-[:focus-visible]:opacity-100">
              Yotsuba Clover
            </span>
          </button>

          <div className="flex flex-col gap-1">
            {PRIMARY_TABS.map((t) => {
              const Icon = t.icon;
              const active = activeTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => onSelect(t.id)}
                  title={t.label}
                  aria-current={active ? 'page' : undefined}
                  className={`flex h-10 w-full items-center overflow-hidden rounded-xl transition-colors ${
                    active
                      ? 'bg-white/[0.1] text-white'
                      : 'text-zinc-400 hover:bg-white/[0.05] hover:text-zinc-100'
                  }`}
                >
                  <div className="flex h-10 w-[47px] shrink-0 items-center justify-center">
                    <Icon
                      className={`h-[18px] w-[18px] ${active ? 'text-accent' : ''}`}
                      strokeWidth={active ? 2.2 : 1.75}
                    />
                  </div>
                  <span className="whitespace-nowrap pr-3 text-[13px] font-medium opacity-0 transition-opacity duration-150 group-hover:opacity-100 group-has-[:focus-visible]:opacity-100">
                    {t.label}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="my-2 h-px bg-white/[0.07]" />

          <div className="flex flex-col gap-1">
            {visibleUtilityTabs.map((t) => {
              const Icon = t.icon;
              const active = activeTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => onSelect(t.id)}
                  title={t.label}
                  aria-current={active ? 'page' : undefined}
                  className={`flex h-10 w-full items-center overflow-hidden rounded-xl transition-colors ${
                    active
                      ? 'bg-white/[0.1] text-white'
                      : 'text-zinc-400 hover:bg-white/[0.05] hover:text-zinc-100'
                  }`}
                >
                  <div className="flex h-10 w-[47px] shrink-0 items-center justify-center">
                    <div className="relative">
                      <Icon
                        className={`h-[18px] w-[18px] ${active ? 'text-accent' : ''}`}
                        strokeWidth={active ? 2.2 : 1.75}
                      />
                      {t.id === 'downloads' && activeDownloadsCount > 0 && (
                        <span className="bg-accent text-accent-fg absolute -right-1.5 -top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[9px] font-bold">
                          {activeDownloadsCount}
                        </span>
                      )}
                      {t.id === 'system' && (
                        <span
                          className={`absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full ring-2 ring-[#08080b] ${
                            allHealthy === null
                              ? 'bg-zinc-500'
                              : allHealthy
                                ? 'bg-emerald-400'
                                : 'bg-amber-400'
                          }`}
                        />
                      )}
                    </div>
                  </div>
                  <span className="whitespace-nowrap pr-3 text-[13px] font-medium opacity-0 transition-opacity duration-150 group-hover:opacity-100 group-has-[:focus-visible]:opacity-100">
                    {t.label}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="border-t border-white/[0.07] p-2.5">
          <button
            type="button"
            onClick={() => onSelect('settings')}
            title="Settings"
            aria-current={settingsActive ? 'page' : undefined}
            className={`flex h-10 w-full items-center overflow-hidden rounded-xl transition-colors ${
              settingsActive
                ? 'bg-white/[0.1] text-white'
                : 'text-zinc-400 hover:bg-white/[0.05] hover:text-zinc-100'
            }`}
          >
            <div className="flex h-10 w-[47px] shrink-0 items-center justify-center">
              <Settings
                className={`h-[18px] w-[18px] ${settingsActive ? 'text-accent' : ''}`}
                strokeWidth={settingsActive ? 2.2 : 1.75}
              />
            </div>
            <span className="whitespace-nowrap pr-3 text-[13px] font-medium opacity-0 transition-opacity duration-150 group-hover:opacity-100 group-has-[:focus-visible]:opacity-100">
              Settings
            </span>
          </button>
        </div>
      </nav>
    </aside>
  );
}
