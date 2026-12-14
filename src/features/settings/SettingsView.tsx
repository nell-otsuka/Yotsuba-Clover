import { Link2, PlayCircle, Shield, SlidersHorizontal, User, Users } from 'lucide-react';
import { GeneralSettings } from '../../api/settingsApi';
import { NotifyFn } from '../../hooks/useToasts';
import { UserAccount, UserRole } from '../../types';
import { canViewAdminPages } from '../../utils/roles';
import { SettingsSectionId } from '../../utils/routes';
import { ExternalPlayer, ExternalPlayers, isTauriRuntime } from '../../utils/tauriDesktop';
import { AniListSection } from './AniListSection';
import { GeneralSettingsSection } from './GeneralSettingsSection';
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
  externalPlayers: ExternalPlayers | null;
  generalSettings: GeneralSettings;
  generalSaving: boolean;
  onUpdateBannerRotation: (seconds: number) => void;
  onChooseExternalPlayer: (player: ExternalPlayer) => void;
  onUpdateProfile: (patch: Partial<UserAccount>) => void;
  onUploadAvatar: (dataUrl: string) => void;
  onRemoveAvatar: () => void;
  onChangePassword: (currentPassword: string, newPassword: string) => Promise<boolean>;
  onAddUser: (username: string, password: string, displayName?: string) => void;
  onChangeUserRole: (userId: string, role: UserRole) => void;
  onResetUserPassword: (userId: string, newPassword: string) => Promise<boolean>;
  onDeleteUser: (userId: string) => void;
  onNotify: NotifyFn;
}

const NAV_ITEMS: {
  id: SettingsSectionId;
  label: string;
  icon: typeof User;
  adminOnly?: boolean;
}[] = [
  { id: 'profile', label: 'Profile & Appearance', icon: User },
  { id: 'playback', label: 'Playback & Subtitles', icon: PlayCircle },
  { id: 'syncplay', label: 'Syncplay', icon: Users },
  { id: 'anilist', label: 'AniList Tracking', icon: Link2 },
  { id: 'users', label: 'Users & Permissions', icon: Shield, adminOnly: true },
  { id: 'general', label: 'General', icon: SlidersHorizontal, adminOnly: true },
];

export function SettingsView({
  currentUser,
  accounts,
  section,
  onSelectSection,
  externalPlayers,
  generalSettings,
  generalSaving,
  onUpdateBannerRotation,
  onChooseExternalPlayer,
  onUpdateProfile,
  onUploadAvatar,
  onRemoveAvatar,
  onChangePassword,
  onAddUser,
  onChangeUserRole,
  onResetUserPassword,
  onDeleteUser,
  onNotify,
}: SettingsViewProps) {
  const isAdmin = currentUser.role === 'admin';
  const canViewAdmin = canViewAdminPages(currentUser.role);

  const activeSection: SettingsSectionId =
    !canViewAdmin && (section === 'users' || section === 'general') ? 'profile' : section;

  return (
    <div className="grid grid-cols-1 gap-6 pb-16 md:grid-cols-[190px_minmax(0,1fr)] lg:grid-cols-[230px_minmax(0,1fr)]">
      <aside className="flex flex-col gap-1">
        <div className="px-3 pb-1.5 text-[10px] font-semibold uppercase tracking-widest text-zinc-500">
          Preferences
        </div>
        {NAV_ITEMS.filter((n) => !n.adminOnly).map((item) => {
          const Icon = item.icon;
          const active = activeSection === item.id;
          return (
            <button
              key={item.id}
              onClick={() => onSelectSection(item.id)}
              className={`flex h-10 items-center gap-3 rounded-xl px-3 text-left text-xs font-semibold transition-colors ${
                active
                  ? 'bg-accent text-accent-fg'
                  : 'text-zinc-400 hover:bg-white/[0.05] hover:text-zinc-100'
              }`}
            >
              <Icon className="h-4 w-4 shrink-0" />
              {item.label}
            </button>
          );
        })}

        {canViewAdmin && (
          <>
            <div className="mt-4 px-3 pb-1.5 text-[10px] font-semibold uppercase tracking-widest text-zinc-500">
              Admin
            </div>
            {NAV_ITEMS.filter((n) => n.adminOnly).map((item) => {
              const Icon = item.icon;
              const active = activeSection === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => onSelectSection(item.id)}
                  className={`flex h-10 items-center gap-3 rounded-xl px-3 text-left text-xs font-semibold transition-colors ${
                    active
                      ? 'bg-accent text-accent-fg'
                      : 'text-zinc-400 hover:bg-white/[0.05] hover:text-zinc-100'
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
        {activeSection === 'general' && canViewAdmin && (
          <GeneralSettingsSection
            isAdmin={isAdmin}
            settings={generalSettings}
            saving={generalSaving}
            onUpdateBannerRotation={onUpdateBannerRotation}
          />
        )}
        {activeSection === 'general' && isAdmin && <SubtitleAccountCard />}
      </div>
    </div>
  );
}
