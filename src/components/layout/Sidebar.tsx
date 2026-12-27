import { useRef } from 'react';
import {
  Compass,
  Download,
  Calendar,
  Activity,
  Settings,
  X,
} from 'lucide-react';
import { useFeatures } from '../../hooks/useFeatures';
import { useBackToClose } from '../../hooks/useBackToClose';
import { useEscapeKey } from '../../hooks/useEscapeKey';
import { usePresence } from '../../hooks/usePresence';
import { useScrollLock } from '../../hooks/useScrollLock';
import { useSwipeToClose } from '../../hooks/useSwipeToClose';
import { useSwipeToOpen } from '../../hooks/useSwipeToOpen';
import type { NavTab, UserAccount } from '../../types';
import { countOf } from '../../utils/anilist';
import { canViewAdminPages } from '../../utils/roles';
import type { HealthTone } from '../../utils/serviceHealth';
import { BrandIcon } from '../ui/BrandIcon';
import { CLOSE_BUTTON_CLASS } from '../ui/buttonClasses';
import { CollectionIcon } from '../ui/CollectionIcon';
import { OVERLAY_BACKDROP_CLASS } from '../ui/overlayClasses';

const HEALTH_DOTS: Record<HealthTone, string> = {
  checking: 'bg-zinc-500',
  healthy: 'bg-emerald-400',
  warning: 'bg-amber-400',
};

interface SidebarProps {
  activeTab: NavTab;
  onSelect: (tab: NavTab) => void;
  activeDownloadsCount: number;
  /** Downloads that will not go on by themselves. */
  stuckDownloadsCount: number;
  hasNewSeasons: boolean;
  health: HealthTone;
  currentUser: UserAccount;
  mobileOpen?: boolean;
  onOpenMobile?: () => void;
  onCloseMobile?: () => void;
}

const UTILITY_TABS: {
  id: NavTab;
  label: string;
  icon: typeof Compass;
  adminOnly?: boolean;
  needs?: 'schedule' | 'discover' | 'downloads';
}[] = [
  { id: 'schedule', label: 'Schedule', icon: Calendar, needs: 'schedule' },
  { id: 'discover', label: 'Discover', icon: Compass, adminOnly: true, needs: 'discover' },
  { id: 'downloads', label: 'Downloads', icon: Download, adminOnly: true, needs: 'downloads' },
  { id: 'system', label: 'System', icon: Activity, adminOnly: true },
];

export function Sidebar({
  activeTab,
  onSelect,
  activeDownloadsCount,
  stuckDownloadsCount,
  hasNewSeasons,
  health,
  currentUser,
  mobileOpen = false,
  onOpenMobile,
  onCloseMobile,
}: SidebarProps) {
  const canViewAdmin = canViewAdminPages(currentUser.role);
  const features = useFeatures();
  const homeTab = features.collections[0]?.id ?? '';
  const visibleUtilityTabs = UTILITY_TABS.filter(
    (t) => (!t.adminOnly || canViewAdmin) && (!t.needs || features[t.needs])
  );
  const settingsActive = activeTab === 'settings';

  const drawerRef = useRef<HTMLElement>(null);
  const backdropRef = useRef<HTMLDivElement>(null);
  useEscapeKey(mobileOpen, () => onCloseMobile?.());
  useBackToClose(mobileOpen, () => onCloseMobile?.());
  useSwipeToClose(
    drawerRef,
    mobileOpen,
    () => ['left'],
    () => onCloseMobile?.()
  );
  useSwipeToOpen(
    drawerRef,
    backdropRef,
    () => onOpenMobile?.(),
    () => onCloseMobile?.()
  );
  useScrollLock(mobileOpen);
  const drawer = usePresence(mobileOpen, 200);

  const handleSelect = (tab: NavTab) => {
    onSelect(tab);
    onCloseMobile?.();
  };

  const renderBadge = (id: NavTab) => (
    <>
      {id === 'downloads' && activeDownloadsCount > 0 && (
        <span
          title={
            stuckDownloadsCount > 0
              ? `${countOf(activeDownloadsCount, 'Download')}, ${stuckDownloadsCount} ${stuckDownloadsCount === 1 ? 'Needs' : 'Need'} Attention`
              : undefined
          }
          className={`absolute -right-2.5 -top-2 flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[9px] font-bold ${
            stuckDownloadsCount > 0 ? 'bg-amber-400 text-black' : 'bg-accent text-accent-fg'
          }`}
        >
          {activeDownloadsCount}
        </span>
      )}
      {id === 'downloads' && activeDownloadsCount === 0 && hasNewSeasons && (
        <span
          title="New Season"
          className="bg-accent absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full ring-2 ring-obsidian"
        />
      )}
      {id === 'system' && (
        <span
          title={health === 'warning' ? 'Needs Attention' : undefined}
          className={`absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full ring-2 ring-obsidian ${
            HEALTH_DOTS[health]
          }`}
        />
      )}
    </>
  );

  return (
    <>
      <aside className="app-chrome group fixed left-0 top-0 bottom-0 z-40 hidden w-[68px] flex-col justify-between border-r border-white/[0.07] bg-obsidian/95 backdrop-blur-xl transition-[width] duration-200 ease-out has-[:focus-visible]:w-52 [@media(hover:hover)]:hover:w-52 sm:flex">
        <nav
          aria-label="Main navigation"
          className="flex flex-1 flex-col justify-between overflow-y-auto"
        >
          <div className="flex flex-col gap-2 px-2.5 pt-4">
            <button
              type="button"
              onClick={() => onSelect(homeTab)}
              className="mb-3 flex h-10 w-full items-center overflow-hidden rounded-xl text-left transition-colors hover:bg-white/[0.05]"
            >
              <div className="flex h-10 w-[47px] shrink-0 items-center justify-center">
                <BrandIcon className="text-accent h-[22px] w-[22px]" />
              </div>
              <span className="whitespace-nowrap pr-3 font-display text-sm font-bold tracking-tight text-white opacity-0 transition-opacity duration-150 group-has-[:focus-visible]:opacity-100 [@media(hover:hover)]:group-hover:opacity-100">
                Yotsuba Clover
              </span>
            </button>

            <div className="flex flex-col gap-1">
              {features.collections.map((t) => {
                const active = activeTab === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => onSelect(t.id)}
                    title={t.name}
                    aria-current={active ? 'page' : undefined}
                    className={`flex h-10 w-full items-center overflow-hidden rounded-xl transition-colors ${
                      active
                        ? 'bg-white/[0.1] text-white'
                        : 'text-zinc-400 hover:bg-white/[0.05] hover:text-zinc-100'
                    }`}
                  >
                    <div className="flex h-10 w-[47px] shrink-0 items-center justify-center">
                      <CollectionIcon name={t.icon}
                        className={`h-[18px] w-[18px] ${active ? 'text-accent' : ''}`}
                        strokeWidth={active ? 2.2 : 1.75}
                      />
                    </div>
                    <span className="min-w-0 truncate pr-3 text-[13px] font-medium opacity-0 transition-opacity duration-150 group-has-[:focus-visible]:opacity-100 [@media(hover:hover)]:group-hover:opacity-100">
                      {t.name}
                    </span>
                  </button>
                );
              })}
            </div>

            {visibleUtilityTabs.length > 0 && <div className="h-4" />}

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
                        {renderBadge(t.id)}
                      </div>
                    </div>
                    <span className="whitespace-nowrap pr-3 text-[13px] font-medium opacity-0 transition-opacity duration-150 group-has-[:focus-visible]:opacity-100 [@media(hover:hover)]:group-hover:opacity-100">
                      {t.label}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="p-2.5">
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
              <span className="whitespace-nowrap pr-3 text-[13px] font-medium opacity-0 transition-opacity duration-150 group-has-[:focus-visible]:opacity-100 [@media(hover:hover)]:group-hover:opacity-100">
                Settings
              </span>
            </button>
          </div>
        </nav>
      </aside>

      {drawer.mounted && (
        <div
          className={`nav-drawer fixed inset-0 z-[55] sm:hidden ${drawer.closing ? 'is-closing' : ''}`}
          role="dialog"
          aria-modal="true"
          aria-label="Navigation menu"
        >
          <div
            ref={backdropRef}
            className={`absolute inset-0 ${OVERLAY_BACKDROP_CLASS} ${drawer.closing ? 'backdrop-exit' : 'backdrop-enter'}`}
            onClick={onCloseMobile}
          />
          <aside
            ref={drawerRef}
            className="nav-drawer-panel absolute inset-y-0 left-0 flex w-72 max-w-[82vw] flex-col border-r border-white/15 bg-surface-elevated shadow-2xl"
          >
            <div className="flex h-14 items-center justify-between border-b border-white/[0.07] pl-5 pr-3.5">
              <button
                type="button"
                onClick={() => handleSelect(homeTab)}
                className="flex items-center gap-2.5 text-left"
              >
                <BrandIcon className="text-accent h-[22px] w-[22px]" />
                <span className="font-display text-sm font-bold tracking-tight text-white">
                  Yotsuba Clover
                </span>
              </button>
              <button
                type="button"
                onClick={onCloseMobile}
                aria-label="Close navigation menu"
                className={CLOSE_BUTTON_CLASS}
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <nav
              aria-label="Mobile navigation"
              className="flex flex-1 flex-col justify-between overflow-y-auto p-3"
            >
              <div className="flex flex-col gap-1">
                {features.collections.map((t) => {
                  const active = activeTab === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => handleSelect(t.id)}
                      aria-current={active ? 'page' : undefined}
                      className={`flex h-11 w-full items-center gap-3 rounded-xl px-3 text-left text-sm font-medium transition-colors ${
                        active
                          ? 'bg-white/[0.1] text-white'
                          : 'text-zinc-300 hover:bg-white/[0.05] hover:text-white'
                      }`}
                    >
                      <CollectionIcon name={t.icon}
                        className={`h-[18px] w-[18px] shrink-0 ${active ? 'text-accent' : ''}`}
                        strokeWidth={active ? 2.2 : 1.75}
                      />
                      <span className="min-w-0 truncate">{t.name}</span>
                    </button>
                  );
                })}

                {visibleUtilityTabs.length > 0 && <div className="h-4" />}

                {visibleUtilityTabs.map((t) => {
                  const Icon = t.icon;
                  const active = activeTab === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => handleSelect(t.id)}
                      aria-current={active ? 'page' : undefined}
                      className={`flex h-11 w-full items-center gap-3 rounded-xl px-3 text-left text-sm font-medium transition-colors ${
                        active
                          ? 'bg-white/[0.1] text-white'
                          : 'text-zinc-300 hover:bg-white/[0.05] hover:text-white'
                      }`}
                    >
                      <div className="relative shrink-0">
                        <Icon
                          className={`h-[18px] w-[18px] ${active ? 'text-accent' : ''}`}
                          strokeWidth={active ? 2.2 : 1.75}
                        />
                        {renderBadge(t.id)}
                      </div>
                      <span className="flex-1">{t.label}</span>
                    </button>
                  );
                })}
              </div>

              <div className="pt-3">
                <button
                  type="button"
                  onClick={() => handleSelect('settings')}
                  aria-current={settingsActive ? 'page' : undefined}
                  className={`flex h-11 w-full items-center gap-3 rounded-xl px-3 text-left text-sm font-medium transition-colors ${
                    settingsActive
                      ? 'bg-white/[0.1] text-white'
                      : 'text-zinc-300 hover:bg-white/[0.05] hover:text-white'
                  }`}
                >
                  <Settings
                    className={`h-[18px] w-[18px] shrink-0 ${settingsActive ? 'text-accent' : ''}`}
                    strokeWidth={settingsActive ? 2.2 : 1.75}
                  />
                  <span>Settings</span>
                </button>
              </div>
            </nav>
          </aside>
        </div>
      )}
    </>
  );
}
