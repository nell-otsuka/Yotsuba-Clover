import type { RefObject } from 'react';
import { useEffect, useRef } from 'react';
import { Activity, Calendar, Compass, Download, X } from 'lucide-react';
import { useBackToClose } from '../../hooks/useBackToClose';
import { useDialogFocus } from '../../hooks/useDialogFocus';
import { useEscapeKey } from '../../hooks/useEscapeKey';
import { useFeatures } from '../../hooks/useFeatures';
import { useSideBar } from '../../hooks/useMediaQuery';
import { usePresence } from '../../hooks/usePresence';
import { useScrollLock } from '../../hooks/useScrollLock';
import { useSwipeToClose } from '../../hooks/useSwipeToClose';
import { useSwipeToOpen } from '../../hooks/useSwipeToOpen';
import type { NavTab, UserAccount } from '../../types';
import { canViewAdminPages } from '../../utils/roles';
import type { HealthTone } from '../../utils/serviceHealth';
import { BrandIcon } from '../ui/BrandIcon';
import { CLOSE_BUTTON_CLASS } from '../ui/buttonClasses';
import { OVERLAY_BACKDROP_CLASS } from '../ui/overlayClasses';
import {
  SidebarCollectionItems,
  SidebarSettingsItem,
  SidebarUtilityItems,
} from './SidebarParts';
import type { SidebarBadgeProps, SidebarUtilityTab } from './SidebarParts';

const SIDEBAR_UTILITY_TABS: SidebarUtilityTab[] = [
  { id: 'schedule', label: 'Schedule', icon: Calendar, needs: 'schedule' },
  { id: 'discover', label: 'Discover', icon: Compass, adminOnly: true, needs: 'discover' },
  { id: 'downloads', label: 'Downloads', icon: Download, adminOnly: true, needs: 'downloads' },
  { id: 'system', label: 'System', icon: Activity, adminOnly: true },
];

interface SidebarNavContentProps {
  collections: { id: string; name: string; icon: string }[];
  homeTab: string;
  utilityTabs: SidebarUtilityTab[];
  activeTab: NavTab;
  settingsActive: boolean;
  badgeState: Omit<SidebarBadgeProps, 'id'>;
  onSelect: (tab: NavTab) => void;
}

function SidebarRail({
  collections,
  homeTab,
  utilityTabs,
  activeTab,
  settingsActive,
  badgeState,
  onSelect,
}: SidebarNavContentProps) {
  return (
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
            <SidebarCollectionItems variant="rail" collections={collections} activeTab={activeTab} onSelect={onSelect} />
          </div>
          {utilityTabs.length > 0 && <div className="h-4" />}
          <div className="flex flex-col gap-1">
            <SidebarUtilityItems variant="rail" utilityTabs={utilityTabs} activeTab={activeTab} badgeState={badgeState} onSelect={onSelect} />
          </div>
        </div>
        <div className="p-2.5">
          <SidebarSettingsItem variant="rail" active={settingsActive} onSelect={onSelect} />
        </div>
      </nav>
    </aside>
  );
}

function SidebarMobileDrawer({
  closing,
  drawerRef,
  backdropRef,
  onClose,
  content,
}: {
  closing: boolean;
  drawerRef: RefObject<HTMLElement | null>;
  backdropRef: RefObject<HTMLDivElement | null>;
  onClose?: () => void;
  content: SidebarNavContentProps;
}) {
  useDialogFocus(drawerRef, !closing);

  return (
    <div
      className={`nav-drawer fixed inset-0 z-[55] sm:hidden ${closing ? 'is-closing' : ''}`}
      role="dialog"
      aria-modal="true"
      aria-label="Navigation menu"
    >
      <div
        ref={backdropRef}
        className={`absolute inset-0 ${OVERLAY_BACKDROP_CLASS} ${closing ? 'backdrop-exit' : 'backdrop-enter'}`}
        onClick={onClose}
      />
      <aside
        ref={drawerRef}
        tabIndex={-1}
        className="nav-drawer-panel absolute inset-y-0 left-0 flex w-72 max-w-[82vw] flex-col border-r border-white/15 bg-surface-elevated pb-[env(safe-area-inset-bottom)] shadow-2xl outline-none"
      >
        <div className="flex h-14 items-center justify-between border-b border-white/[0.07] pl-5 pr-3.5">
          <button
            type="button"
            onClick={() => content.onSelect(content.homeTab)}
            className="flex items-center gap-2.5 text-left"
          >
            <BrandIcon className="text-accent h-[22px] w-[22px]" />
            <span className="font-display text-sm font-bold tracking-tight text-white">
              Yotsuba Clover
            </span>
          </button>
          <button
            type="button"
            onClick={onClose}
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
            <SidebarCollectionItems variant="drawer" collections={content.collections} activeTab={content.activeTab} onSelect={content.onSelect} />
            {content.utilityTabs.length > 0 && <div className="h-4" />}
            <SidebarUtilityItems variant="drawer" utilityTabs={content.utilityTabs} activeTab={content.activeTab} badgeState={content.badgeState} onSelect={content.onSelect} />
          </div>
          <div className="pt-3">
            <SidebarSettingsItem variant="drawer" active={content.settingsActive} onSelect={content.onSelect} />
          </div>
        </nav>
      </aside>
    </div>
  );
}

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
  const visibleUtilityTabs = SIDEBAR_UTILITY_TABS.filter(
    (t) => (!t.adminOnly || canViewAdmin) && (!t.needs || features[t.needs])
  );
  const settingsActive = activeTab === 'settings';
  const badgeState = { activeDownloadsCount, stuckDownloadsCount, hasNewSeasons, health };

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
  const hasSideBar = useSideBar();
  useEffect(() => {
    // A phone that is turned shows the side bar instead, and must not stay locked behind the menu
    if (mobileOpen && hasSideBar) onCloseMobile?.();
  }, [mobileOpen, hasSideBar, onCloseMobile]);
  const drawer = usePresence(mobileOpen, 200);
  useScrollLock(drawer.mounted);

  const handleSelect = (tab: NavTab) => {
    onSelect(tab);
    onCloseMobile?.();
  };

  const navContent: SidebarNavContentProps = {
    collections: features.collections,
    homeTab,
    utilityTabs: visibleUtilityTabs,
    activeTab,
    settingsActive,
    badgeState,
    onSelect,
  };

  return (
    <>
      <SidebarRail {...navContent} />
      {drawer.mounted && (
        <SidebarMobileDrawer
          closing={drawer.closing}
          drawerRef={drawerRef}
          backdropRef={backdropRef}
          onClose={onCloseMobile}
          content={{ ...navContent, onSelect: handleSelect }}
        />
      )}
    </>
  );
}
