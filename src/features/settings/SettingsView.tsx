import { ComponentType, useEffect, useRef } from 'react';
import {
  Blocks,
  Download,
  LibraryBig,
  Loader2,
  Monitor,
  PlayCircle,
  Shield,
  User,
  Users,
} from 'lucide-react';
import { GeneralSettings, HostChoices, ServiceId } from '../../api/settingsApi';
import { AniListIcon } from '../../components/ui/AniListIcon';
import { useFeatures } from '../../hooks/useFeatures';
import { DesktopUpdate } from '../../hooks/useDesktopUpdate';
import { NotifyFn } from '../../hooks/useToasts';
import { MediaItem, ServiceHealth, UserAccount, UserRole } from '../../types';
import { canViewAdminPages } from '../../utils/roles';
import { SettingsSectionId } from '../../utils/routes';
import { ExternalPlayers, isTauriRuntime } from '../../utils/tauriDesktop';
import { CollectionsList } from '../collections/CollectionsList';
import { LibrariesList } from '../libraries/LibrariesList';
import { ServicesList } from '../services/ServicesList';
import { AniListSection } from './AniListSection';
import { DesktopAppSection } from './DesktopAppSection';
import { ExternalPlayerSection } from './ExternalPlayerSection';
import { BannerSettings, DownloadSettings } from './HostSettings';
import { PlaybackSection } from './PlaybackSection';
import { ProfileSection } from './ProfileSection';
import { ScreenshotSection } from './ScreenshotSection';
import { SyncplaySection } from './SyncplaySection';
import { UsersAdminSection } from './UsersAdminSection';

export type { SettingsSectionId };

interface SettingsViewProps {
  currentUser: UserAccount;
  accounts: UserAccount[];
  section: SettingsSectionId;
  onSelectSection: (section: SettingsSectionId) => void;
  desktopUpdate: DesktopUpdate;
  externalPlayers: ExternalPlayers | null;
  generalSettings: GeneralSettings;
  hostChoices: HostChoices | null;
  generalSaving: boolean;
  onUpdateGeneral: (patch: Partial<GeneralSettings>) => Promise<boolean>;
  onLibrariesChanged: () => Promise<void>;
  items: MediaItem[];
  /** After a service was added, changed or removed. */
  onServicesChanged: () => void;
  serviceHealth: ServiceHealth[];
  /** The service to show first. */
  serviceToOpen: ServiceId | null;
  onChooseExternalPlayer: () => void;
  onUpdateProfile: (patch: Partial<UserAccount>) => void;
  onUploadAvatar: (file: File) => Promise<void>;
  onRemoveAvatar: () => void;
  onChangePassword: (currentPassword: string, newPassword: string) => Promise<boolean>;
  onAddUser: (
    username: string,
    password: string,
    displayName: string | undefined,
    role: UserRole
  ) => Promise<boolean>;
  onChangeUserRole: (account: UserAccount, role: UserRole) => void;
  onResetUserPassword: (userId: string, newPassword: string) => Promise<boolean>;
  onDeleteUser: (account: UserAccount) => void;
  /** After something changed what counts as seen. */
  onLibraryChanged: () => void;
  onNotify: NotifyFn;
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
  desktopUpdate,
  externalPlayers,
  generalSettings,
  hostChoices,
  generalSaving,
  onUpdateGeneral,
  onLibrariesChanged,
  items,
  onServicesChanged,
  serviceHealth,
  serviceToOpen,
  onChooseExternalPlayer,
  onUpdateProfile,
  onUploadAvatar,
  onRemoveAvatar,
  onChangePassword,
  onAddUser,
  onChangeUserRole,
  onResetUserPassword,
  onDeleteUser,
  onLibraryChanged,
  onNotify,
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
  const updateUser = (_id: string, patch: Partial<UserAccount>) => onUpdateProfile(patch);

  return (
    <div className="grid grid-cols-1 gap-5 pb-16 md:grid-cols-[190px_minmax(0,1fr)] md:gap-6 lg:grid-cols-[230px_minmax(0,1fr)]">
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

      <div className="flex max-w-3xl flex-col gap-5">
        {activeSection === 'profile' && (
          <ProfileSection
            currentUser={currentUser}
            onUpdateProfile={onUpdateProfile}
            onUploadAvatar={onUploadAvatar}
            onRemoveAvatar={onRemoveAvatar}
            onChangePassword={onChangePassword}
          />
        )}
        {activeSection === 'playback' && (
          <PlaybackSection currentUser={currentUser} onUpdateUser={updateUser} />
        )}
        {activeSection === 'syncplay' && (
          <SyncplaySection currentUser={currentUser} onUpdateUser={updateUser} />
        )}
        {activeSection === 'anilist' && (
          <AniListSection
            currentUser={currentUser}
            onUpdateUser={updateUser}
            onLibraryChanged={onLibraryChanged}
            onNotify={onNotify}
          />
        )}
        {activeSection === 'desktop' && (
          <>
            {externalPlayers && (
              <ExternalPlayerSection
                currentUser={currentUser}
                onUpdateUser={updateUser}
                externalPlayers={externalPlayers}
                onChooseExternalPlayer={onChooseExternalPlayer}
              />
            )}
            <ScreenshotSection onNotify={onNotify} />
            <DesktopAppSection update={desktopUpdate} />
          </>
        )}
        {activeSection === 'users' && (
          <UsersAdminSection
            currentUserId={currentUser.id}
            isAdmin={isAdmin}
            accounts={accounts}
            onAddUser={onAddUser}
            onChangeRole={onChangeUserRole}
            onResetPassword={onResetUserPassword}
            onDeleteUser={onDeleteUser}
          />
        )}
        {activeSection === 'services' && (
          <section className="glass-panel flex flex-col gap-5 rounded-2xl p-5">
            <ServicesList
              settings={generalSettings}
              onUpdateSettings={onUpdateGeneral}
              onChanged={onServicesChanged}
              health={serviceHealth}
              openFirst={serviceToOpen}
            />
            <p className="text-[11px] text-zinc-500">
              The port, the data folder and the Docker project stay in the .env file, because
              Yotsuba needs them to start.
            </p>
          </section>
        )}
        {(activeSection === 'library' || activeSection === 'downloads') && !hostChoices && (
          <Loader2
            className="mx-auto my-16 h-6 w-6 animate-spin text-zinc-500"
            aria-label="Loading"
          />
        )}
        {activeSection === 'library' && hostChoices && (
          <section className="glass-panel flex flex-col gap-6 rounded-2xl p-5">
            <LibrariesList
              choices={hostChoices}
              onUpdate={onUpdateGeneral}
              onChanged={onLibrariesChanged}
            />
            <CollectionsList
              settings={generalSettings}
              choices={hostChoices}
              items={items}
              accounts={accounts}
              saving={generalSaving}
              onUpdate={onUpdateGeneral}
            />
            <BannerSettings settings={generalSettings} onUpdate={onUpdateGeneral} />
          </section>
        )}
        {activeSection === 'downloads' && hostChoices && (
          <section className="glass-panel flex flex-col gap-6 rounded-2xl p-5">
            <DownloadSettings
              settings={generalSettings}
              choices={hostChoices}
              onUpdate={onUpdateGeneral}
            />
          </section>
        )}
      </div>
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
