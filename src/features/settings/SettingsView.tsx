import type { ComponentType } from 'react';
import { useEffect, useRef } from 'react';
import {
  Blocks,
  Download,
  LibraryBig,
  Monitor,
  PlayCircle,
  Shield,
  User,
  Users,
} from 'lucide-react';
import type { GeneralSettings, HostChoices, ServiceId } from '../../api/settingsApi';
import { AniListIcon } from '../../components/ui/AniListIcon';
import { useFeatures } from '../../hooks/useFeatures';
import type { DesktopUpdate } from '../../hooks/useDesktopUpdate';
import type { NotifyFn } from '../../hooks/useToasts';
import type { MediaItem, ServiceHealth, UserAccount, UserRole } from '../../types';
import { canViewAdminPages } from '../../utils/roles';
import type { SettingsSectionId } from '../../utils/routes';
import type { ExternalPlayers } from '../../utils/tauriDesktop';
import { isTauriRuntime } from '../../utils/tauriDesktop';
import { SettingsSectionContent } from './SettingsSectionContent';

export type { SettingsSectionId };

export interface SettingsAppProps {
  desktopUpdate: DesktopUpdate;
  externalPlayers: ExternalPlayers | null;
  generalSettings: GeneralSettings;
  hostChoices: HostChoices | null;
  generalSaving: boolean;
  serviceHealth: ServiceHealth[];
  /** The service to show first. */
  serviceToOpen: ServiceId | null;
  onUpdateGeneral: (patch: Partial<GeneralSettings>) => Promise<boolean>;
  onChooseExternalPlayer: () => void;
  onLibrariesChanged: () => Promise<void>;
  /** After a service was added, changed or removed. */
  onServicesChanged: () => void;
  /** After something changed what counts as seen. */
  onLibraryChanged: () => void;
  onNotify: NotifyFn;
}

export interface SettingsProfileActions {
  onUpdateProfile: (patch: Partial<UserAccount>) => void;
  onUploadAvatar: (file: File) => Promise<void>;
  onRemoveAvatar: () => void;
  onChangePassword: (currentPassword: string, newPassword: string) => Promise<boolean>;
}

export interface SettingsUserAdminActions {
  onAddUser: (
    username: string,
    password: string,
    displayName: string | undefined,
    role: UserRole
  ) => Promise<boolean>;
  onChangeUserRole: (account: UserAccount, role: UserRole) => void;
  onResetUserPassword: (userId: string, newPassword: string) => Promise<boolean>;
  onDeleteUser: (account: UserAccount) => void;
}

export interface SettingsViewProps {
  currentUser: UserAccount;
  accounts: UserAccount[];
  section: SettingsSectionId;
  onSelectSection: (section: SettingsSectionId) => void;
  items: MediaItem[];
  app: SettingsAppProps;
  profileActions: SettingsProfileActions;
  userAdminActions: SettingsUserAdminActions;
}

interface NavItem {
  id: SettingsSectionId;
  label: string;
  icon: ComponentType<{ className?: string }>;
  isShown?: boolean;
}

export function SettingsView({
  currentUser,
  accounts,
  section,
  onSelectSection,
  items,
  app,
  profileActions,
  userAdminActions,
}: SettingsViewProps) {
  const isAdmin = currentUser.role === 'admin';
  const canViewAdmin = canViewAdminPages(currentUser.role);
  const features = useFeatures();

  const own: NavItem[] = [
    { id: 'profile', label: 'Profile & Appearance', icon: User },
    { id: 'playback', label: 'Playback & Subtitles', icon: PlayCircle },
    { id: 'syncplay', label: 'Syncplay', icon: Users, isShown: features.syncplay },
    { id: 'anilist', label: 'AniList', icon: AniListIcon, isShown: features.anilist },
    { id: 'desktop', label: 'Desktop App', icon: Monitor, isShown: isTauriRuntime() },
  ];
  // The first setup asks in the same order
  const shared: NavItem[] = [
    { id: 'users', label: 'Accounts', icon: Shield, isShown: canViewAdmin },
    { id: 'services', label: 'Services', icon: Blocks, isShown: isAdmin },
    { id: 'library', label: 'Library', icon: LibraryBig, isShown: isAdmin },
    {
      id: 'downloads',
      label: features.torrents ? 'Downloads & Subtitles' : 'Subtitles',
      icon: Download,
      isShown: isAdmin,
    },
  ];
  const activeSection =
    [...own, ...shared].find(({ id, isShown = true }) => id === section && isShown)?.id ??
    'profile';

  return (
    <div className="grid grid-cols-1 gap-5 pb-16 md:grid-cols-[190px_minmax(0,1fr)] md:gap-6 lg:grid-cols-[230px_minmax(0,1fr)]">
      <h1 className="sr-only">Settings</h1>
      <aside className="flex min-w-0 flex-col gap-4">
        <NavGroup
          title="Personal"
          items={own}
          activeSection={activeSection}
          onSelect={onSelectSection}
        />
        <NavGroup
          title="Admin"
          items={shared}
          activeSection={activeSection}
          onSelect={onSelectSection}
        />
      </aside>

      <SettingsSectionContent
        activeSection={activeSection}
        currentUser={currentUser}
        accounts={accounts}
        isAdmin={isAdmin}
        items={items}
        app={app}
        profileActions={profileActions}
        userAdminActions={userAdminActions}
      />
    </div>
  );
}

interface NavGroupProps {
  title: string;
  items: NavItem[];
  activeSection: SettingsSectionId;
  onSelect: (section: SettingsSectionId) => void;
}

/** One scrolling row on phones, a list beside the settings on larger screens. */
function NavGroup({ title, items, activeSection, onSelect }: NavGroupProps) {
  const shown = items.filter(({ isShown = true }) => isShown);

  // Keep the open one in view
  const rowRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const row = rowRef.current;
    const tab = row?.querySelector<HTMLElement>('[aria-current]');
    if (row && tab) row.scrollLeft = tab.offsetLeft - (row.clientWidth - tab.offsetWidth) / 2;
  }, [activeSection]);

  if (shown.length === 0) return null;
  return (
    <div>
      <h2 className="pb-1.5 text-[10px] font-semibold uppercase tracking-widest text-zinc-500 md:px-3">
        {title}
      </h2>
      <nav
        ref={rowRef}
        aria-label={title}
        className="no-scrollbar relative -mx-3.5 flex flex-row items-center gap-1.5 overflow-x-auto px-3.5 sm:-mx-7 sm:px-7 md:mx-0 md:flex-col md:items-stretch md:gap-1 md:overflow-visible md:px-0"
      >
        {shown.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            aria-current={activeSection === id ? 'page' : undefined}
            onClick={() => onSelect(id)}
            className={`flex h-9 shrink-0 items-center gap-2 whitespace-nowrap rounded-xl border px-3 text-left text-xs font-semibold transition-colors md:h-10 md:shrink md:gap-3 ${
              activeSection === id
                ? 'bg-accent text-accent-fg border-transparent'
                : 'border-white/[0.08] bg-white/[0.025] text-zinc-300 hover:bg-white/[0.06] hover:text-white md:border-transparent md:bg-transparent md:text-zinc-400'
            }`}
          >
            <Icon className="h-4 w-4 shrink-0" />
            {label}
          </button>
        ))}
      </nav>
    </div>
  );
}
