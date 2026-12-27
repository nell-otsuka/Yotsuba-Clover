import { ComponentType, useEffect, useRef } from 'react';
import {
  Blocks,
  LibraryBig,
  PlayCircle,
  Shield,
  SlidersHorizontal,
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
import { ServicesList } from '../services/ServicesList';
import { AniListSection } from './AniListSection';
import { DesktopAppSection } from './DesktopAppSection';
import { GeneralSettingsSection } from './GeneralSettingsSection';
import { LibrarySettings } from './HostSettings';
import { PlaybackSection } from './PlaybackSection';
import { ProfileSection } from './ProfileSection';
import { ScreenshotSection } from './ScreenshotSection';
import { SubtitleAccountCard } from './SubtitleAccountCard';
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
  onAddUser: (username: string, password: string, displayName?: string) => Promise<boolean>;
  onChangeUserRole: (account: UserAccount, role: UserRole) => void;
  onResetUserPassword: (userId: string, newPassword: string) => Promise<boolean>;
  onDeleteUser: (account: UserAccount) => void;
  /** After something changed what counts as seen. */
  onLibraryChanged: () => void;
  onNotify: NotifyFn;
}

const NAV_ITEMS: {
  id: SettingsSectionId;
  label: string;
  icon: ComponentType<{ className?: string }>;
  adminOnly?: boolean;
  /** Moderators do not see it. */
  fullAdminOnly?: boolean;
  needs?: 'syncplay' | 'anilist';
}[] = [
  { id: 'profile', label: 'Profile & Appearance', icon: User },
  { id: 'playback', label: 'Playback & Subtitles', icon: PlayCircle },
  { id: 'syncplay', label: 'Syncplay', icon: Users, needs: 'syncplay' },
  { id: 'anilist', label: 'AniList', icon: AniListIcon, needs: 'anilist' },
  { id: 'users', label: 'Accounts', icon: Shield, adminOnly: true },
  {
    id: 'collections',
    label: 'Collections',
    icon: LibraryBig,
    adminOnly: true,
    fullAdminOnly: true,
  },
  { id: 'services', label: 'Services', icon: Blocks, adminOnly: true, fullAdminOnly: true },
  { id: 'general', label: 'General', icon: SlidersHorizontal, adminOnly: true },
];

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
  const navItems = NAV_ITEMS.filter(
    (n) => (!n.needs || features[n.needs]) && (!n.fullAdminOnly || isAdmin)
  );

  const activeSection: SettingsSectionId =
    ((section === 'services' || section === 'collections') && !isAdmin) ||
    (!canViewAdmin && (section === 'users' || section === 'general'))
      ? 'profile'
      : section;

  // On phones the sections are one scrolling row: keep the open one in view
  const tabsRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const row = tabsRef.current;
    const tab = row?.querySelector<HTMLElement>('[aria-current]');
    if (row && tab) row.scrollLeft = tab.offsetLeft - (row.clientWidth - tab.offsetWidth) / 2;
  }, [activeSection]);

  return (
    <div className="grid grid-cols-1 gap-5 pb-16 md:grid-cols-[190px_minmax(0,1fr)] md:gap-6 lg:grid-cols-[230px_minmax(0,1fr)]">
      <aside
        ref={tabsRef}
        className="no-scrollbar relative -mx-3.5 flex flex-row items-center gap-1.5 overflow-x-auto px-3.5 pb-1 sm:-mx-7 sm:px-7 md:mx-0 md:px-0 md:flex-col md:items-stretch md:gap-1 md:overflow-visible md:pb-0"
      >
        <div className="hidden px-3 pb-1.5 text-[10px] font-semibold uppercase tracking-widest text-zinc-500 md:block">
          Preferences
        </div>
        {navItems
          .filter((n) => !n.adminOnly)
          .map((item) => {
            const Icon = item.icon;
            const active = activeSection === item.id;
            return (
              <button
                key={item.id}
                aria-current={active ? 'page' : undefined}
                onClick={() => onSelectSection(item.id)}
                className={`flex h-9 shrink-0 items-center gap-2 whitespace-nowrap rounded-xl border px-3 text-left text-xs font-semibold transition-colors md:h-10 md:shrink md:gap-3 ${
                  active
                    ? 'bg-accent text-accent-fg border-transparent'
                    : 'border-white/[0.08] bg-white/[0.025] text-zinc-300 hover:bg-white/[0.06] hover:text-white md:border-transparent md:bg-transparent md:text-zinc-400'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                {item.label}
              </button>
            );
          })}

        {canViewAdmin && (
          <>
            <div className="mt-4 hidden px-3 pb-1.5 text-[10px] font-semibold uppercase tracking-widest text-zinc-500 md:block">
              Admin
            </div>
            <div className="mx-1 h-5 w-px shrink-0 bg-white/[0.1] md:hidden" aria-hidden="true" />
            {navItems
              .filter((n) => n.adminOnly)
              .map((item) => {
                const Icon = item.icon;
                const active = activeSection === item.id;
                return (
                  <button
                    key={item.id}
                    aria-current={active ? 'page' : undefined}
                    onClick={() => onSelectSection(item.id)}
                    className={`flex h-9 shrink-0 items-center gap-2 whitespace-nowrap rounded-xl border px-3 text-left text-xs font-semibold transition-colors md:h-10 md:shrink md:gap-3 ${
                      active
                        ? 'bg-accent text-accent-fg border-transparent'
                        : 'border-white/[0.08] bg-white/[0.025] text-zinc-300 hover:bg-white/[0.06] hover:text-white md:border-transparent md:bg-transparent md:text-zinc-400'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    {item.label}
                  </button>
                );
              })}
          </>
        )}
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
          <PlaybackSection
            currentUser={currentUser}
            onUpdateUser={(_id, patch) => onUpdateProfile(patch)}
            externalPlayers={externalPlayers}
            onChooseExternalPlayer={onChooseExternalPlayer}
          />
        )}
        {activeSection === 'playback' && isTauriRuntime() && (
          <ScreenshotSection onNotify={onNotify} />
        )}
        {activeSection === 'playback' && <DesktopAppSection update={desktopUpdate} />}
        {activeSection === 'syncplay' && (
          <SyncplaySection
            currentUser={currentUser}
            onUpdateUser={(_id, patch) => onUpdateProfile(patch)}
          />
        )}
        {activeSection === 'anilist' && (
          <AniListSection
            currentUser={currentUser}
            onUpdateUser={(_id, patch) => onUpdateProfile(patch)}
            onLibraryChanged={onLibraryChanged}
            onNotify={onNotify}
          />
        )}
        {activeSection === 'users' && canViewAdmin && (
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
        {activeSection === 'collections' && hostChoices && (
          <section className="glass-panel flex flex-col gap-6 rounded-2xl p-5">
            <CollectionsList
              settings={generalSettings}
              choices={hostChoices}
              items={items}
              accounts={accounts}
              saving={generalSaving}
              onUpdate={onUpdateGeneral}
            />
            <LibrarySettings
              settings={generalSettings}
              choices={hostChoices}
              onUpdate={onUpdateGeneral}
            />
          </section>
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
        {activeSection === 'general' && canViewAdmin && (
          <GeneralSettingsSection
            isAdmin={isAdmin}
            settings={generalSettings}
            choices={hostChoices}
            saving={generalSaving}
            onUpdate={onUpdateGeneral}
          />
        )}
        {activeSection === 'general' && isAdmin && features.subtitleSearch && (
          <SubtitleAccountCard />
        )}
      </div>
    </div>
  );
}
