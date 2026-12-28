import type { ReactNode } from 'react';
import { Activity, Calendar, Compass, Download, Settings } from 'lucide-react';
import type { NavTab } from '../../types';
import { countOf } from '../../utils/anilist';
import type { HealthTone } from '../../utils/serviceHealth';
import { CollectionIcon } from '../ui/CollectionIcon';

const HEALTH_DOTS: Record<HealthTone, string> = {
  checking: 'bg-zinc-500',
  healthy: 'bg-emerald-400',
  warning: 'bg-amber-400',
};

export interface SidebarUtilityTab {
  id: NavTab;
  label: string;
  icon: typeof Compass;
  adminOnly?: boolean;
  needs?: 'schedule' | 'discover' | 'downloads';
}

export const SIDEBAR_UTILITY_TABS: SidebarUtilityTab[] = [
  { id: 'schedule', label: 'Schedule', icon: Calendar, needs: 'schedule' },
  { id: 'discover', label: 'Discover', icon: Compass, adminOnly: true, needs: 'discover' },
  { id: 'downloads', label: 'Downloads', icon: Download, adminOnly: true, needs: 'downloads' },
  { id: 'system', label: 'System', icon: Activity, adminOnly: true },
];

export interface SidebarBadgeProps {
  id: NavTab;
  activeDownloadsCount: number;
  stuckDownloadsCount: number;
  hasNewSeasons: boolean;
  health: HealthTone;
}

function SidebarBadge({
  id,
  activeDownloadsCount,
  stuckDownloadsCount,
  hasNewSeasons,
  health,
}: SidebarBadgeProps) {
  if (id === 'downloads' && activeDownloadsCount > 0) {
    const title =
      stuckDownloadsCount > 0
        ? `${countOf(activeDownloadsCount, 'Download')}, ${stuckDownloadsCount} ${stuckDownloadsCount === 1 ? 'Needs' : 'Need'} Attention`
        : undefined;
    return (
      <span
        title={title}
        className={`absolute -right-2.5 -top-2 flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[9px] font-bold ${
          stuckDownloadsCount > 0 ? 'bg-amber-400 text-black' : 'bg-accent text-accent-fg'
        }`}
      >
        {activeDownloadsCount}
      </span>
    );
  }
  if (id === 'downloads' && activeDownloadsCount === 0 && hasNewSeasons) {
    return (
      <span
        title="New Season"
        className="bg-accent absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full ring-2 ring-obsidian"
      />
    );
  }
  if (id === 'system') {
    return (
      <span
        title={health === 'warning' ? 'Needs Attention' : undefined}
        className={`absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full ring-2 ring-obsidian ${HEALTH_DOTS[health]}`}
      />
    );
  }
  return null;
}

interface SidebarNavItemProps {
  variant: 'rail' | 'drawer';
  label: string;
  active: boolean;
  icon: ReactNode;
  badge?: ReactNode;
  labelClassName?: string;
  onClick: () => void;
}

function SidebarNavItem({
  variant,
  label,
  active,
  icon,
  badge,
  labelClassName,
  onClick,
}: SidebarNavItemProps) {
  if (variant === 'rail') {
    return (
      <button
        type="button"
        onClick={onClick}
        title={label}
        aria-current={active ? 'page' : undefined}
        className={`flex h-10 w-full items-center overflow-hidden rounded-xl transition-colors ${
          active
            ? 'bg-white/[0.1] text-white'
            : 'text-zinc-400 hover:bg-white/[0.05] hover:text-zinc-100'
        }`}
      >
        <div className="flex h-10 w-[47px] shrink-0 items-center justify-center">
          {badge ? (
            <div className="relative">
              {icon}
              {badge}
            </div>
          ) : (
            icon
          )}
        </div>
        <span
          className={`${labelClassName ?? 'whitespace-nowrap'} pr-3 text-[13px] font-medium opacity-0 transition-opacity duration-150 group-has-[:focus-visible]:opacity-100 [@media(hover:hover)]:group-hover:opacity-100`}
        >
          {label}
        </span>
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={active ? 'page' : undefined}
      className={`flex h-11 w-full items-center gap-3 rounded-xl px-3 text-left text-sm font-medium transition-colors ${
        active
          ? 'bg-white/[0.1] text-white'
          : 'text-zinc-300 hover:bg-white/[0.05] hover:text-white'
      }`}
    >
      {badge ? (
        <div className="relative shrink-0">
          {icon}
          {badge}
        </div>
      ) : (
        icon
      )}
      <span className={labelClassName}>{label}</span>
    </button>
  );
}

interface SidebarNavItemsProps {
  variant: 'rail' | 'drawer';
  collections: { id: string; name: string; icon: string }[];
  utilityTabs: SidebarUtilityTab[];
  activeTab: NavTab;
  badgeState: Omit<SidebarBadgeProps, 'id'>;
  onSelect: (tab: NavTab) => void;
}

export function SidebarCollectionItems({
  variant,
  collections,
  activeTab,
  onSelect,
}: Pick<SidebarNavItemsProps, 'variant' | 'collections' | 'activeTab' | 'onSelect'>) {
  return (
    <>
      {collections.map((t) => {
        const active = activeTab === t.id;
        return (
          <SidebarNavItem
            key={t.id}
            variant={variant}
            label={t.name}
            active={active}
            labelClassName="min-w-0 truncate"
            onClick={() => onSelect(t.id)}
            icon={
              <CollectionIcon
                name={t.icon}
                className={`h-[18px] w-[18px] ${variant === 'drawer' ? 'shrink-0 ' : ''}${active ? 'text-accent' : ''}`}
                strokeWidth={active ? 2.2 : 1.75}
              />
            }
          />
        );
      })}
    </>
  );
}

export function SidebarUtilityItems({
  variant,
  utilityTabs,
  activeTab,
  badgeState,
  onSelect,
}: Omit<SidebarNavItemsProps, 'collections'>) {
  return (
    <>
      {utilityTabs.map((t) => {
        const Icon = t.icon;
        const active = activeTab === t.id;
        return (
          <SidebarNavItem
            key={t.id}
            variant={variant}
            label={t.label}
            active={active}
            labelClassName={variant === 'drawer' ? 'flex-1' : 'whitespace-nowrap'}
            onClick={() => onSelect(t.id)}
            icon={
              <Icon
                className={`h-[18px] w-[18px] ${active ? 'text-accent' : ''}`}
                strokeWidth={active ? 2.2 : 1.75}
              />
            }
            badge={<SidebarBadge id={t.id} {...badgeState} />}
          />
        );
      })}
    </>
  );
}

export function SidebarSettingsItem({
  variant,
  active,
  onSelect,
}: {
  variant: 'rail' | 'drawer';
  active: boolean;
  onSelect: (tab: NavTab) => void;
}) {
  return (
    <SidebarNavItem
      variant={variant}
      label="Settings"
      active={active}
      onClick={() => onSelect('settings')}
      icon={
        <Settings
          className={`h-[18px] w-[18px] ${variant === 'drawer' ? 'shrink-0 ' : ''}${active ? 'text-accent' : ''}`}
          strokeWidth={active ? 2.2 : 1.75}
        />
      }
    />
  );
}
