import { Loader2 } from 'lucide-react';
import type { MediaItem, UserAccount } from '../../types';
import type { SettingsSectionId } from '../../utils/routes';
import { CollectionsList } from '../collections';
import { LibrariesList } from '../libraries';
import { ServicesList } from '../services';
import { AniListSection } from './AniListSection';
import { AnimeSettings } from './AnimeSettings';
import { DesktopAppSection } from './DesktopAppSection';
import { ExternalPlayerSection } from './ExternalPlayerSection';
import { BannerSettings, DownloadSettings } from './HostSettings';
import { PlaybackSection } from './PlaybackSection';
import { ProfileSection } from './ProfileSection';
import { ScreenshotSection } from './ScreenshotSection';
import type {
  SettingsAppProps,
  SettingsProfileActions,
  SettingsUserAdminActions,
} from './SettingsView';
import { SyncplaySection } from './SyncplaySection';
import { UsersAdminSection } from './UsersAdminSection';

interface SettingsSectionContentProps {
  activeSection: SettingsSectionId;
  currentUser: UserAccount;
  accounts: UserAccount[];
  isAdmin: boolean;
  items: MediaItem[];
  app: SettingsAppProps;
  profileActions: SettingsProfileActions;
  userAdminActions: SettingsUserAdminActions;
}

export function SettingsSectionContent({
  activeSection,
  currentUser,
  accounts,
  isAdmin,
  items,
  app,
  profileActions,
  userAdminActions,
}: SettingsSectionContentProps) {
  return (
    <div className="flex max-w-3xl flex-col gap-5">
      {activeSection === 'profile' && (
        <ProfileSection
          currentUser={currentUser}
          onUpdateProfile={profileActions.onUpdateProfile}
          onUploadAvatar={profileActions.onUploadAvatar}
          onRemoveAvatar={profileActions.onRemoveAvatar}
          onChangePassword={profileActions.onChangePassword}
        />
      )}
      {activeSection === 'playback' && (
        <PlaybackSection currentUser={currentUser} onUpdateUser={profileActions.onUpdateProfile} />
      )}
      {activeSection === 'syncplay' && (
        <SyncplaySection currentUser={currentUser} onUpdateUser={profileActions.onUpdateProfile} />
      )}
      {activeSection === 'anilist' && (
        <AniListSection
          currentUser={currentUser}
          onUpdateUser={profileActions.onUpdateProfile}
          onLibraryChanged={app.onLibraryChanged}
          onNotify={app.onNotify}
        />
      )}
      {activeSection === 'desktop' && (
        <>
          {app.externalPlayers && (
            <ExternalPlayerSection
              currentUser={currentUser}
              onUpdateUser={profileActions.onUpdateProfile}
              externalPlayers={app.externalPlayers}
              onChooseExternalPlayer={app.onChooseExternalPlayer}
            />
          )}
          <ScreenshotSection onNotify={app.onNotify} />
          <DesktopAppSection update={app.desktopUpdate} />
        </>
      )}
      {activeSection === 'users' && (
        <UsersAdminSection
          currentUserId={currentUser.id}
          isAdmin={isAdmin}
          accounts={accounts}
          onAddUser={userAdminActions.onAddUser}
          onChangeRole={userAdminActions.onChangeUserRole}
          onResetPassword={userAdminActions.onResetUserPassword}
          onDeleteUser={userAdminActions.onDeleteUser}
        />
      )}
      {activeSection === 'services' && (
        <section className="glass-panel flex flex-col gap-5 rounded-2xl p-5">
          <ServicesList
            settings={app.generalSettings}
            onUpdateSettings={app.onUpdateGeneral}
            onChanged={app.onServicesChanged}
            health={app.serviceHealth}
            openFirst={app.serviceToOpen}
          />
        </section>
      )}
      {(activeSection === 'library' || activeSection === 'downloads') && !app.hostChoices && (
        <Loader2
          className="mx-auto my-16 h-6 w-6 animate-spin text-zinc-500"
          aria-label="Loading"
        />
      )}
      {activeSection === 'library' && app.hostChoices && (
        <section className="glass-panel flex flex-col gap-6 rounded-2xl p-5">
          <LibrariesList
            choices={app.hostChoices}
            onUpdate={app.onUpdateGeneral}
            onChanged={app.onLibrariesChanged}
          />
          <AnimeSettings
            settings={app.generalSettings}
            saving={app.generalSaving}
            onUpdate={app.onUpdateGeneral}
          />
          <CollectionsList
            settings={app.generalSettings}
            choices={app.hostChoices}
            items={items}
            accounts={accounts}
            saving={app.generalSaving}
            onUpdate={app.onUpdateGeneral}
          />
          <BannerSettings settings={app.generalSettings} onUpdate={app.onUpdateGeneral} />
        </section>
      )}
      {activeSection === 'downloads' && app.hostChoices && (
        <section className="glass-panel flex flex-col gap-6 rounded-2xl p-5">
          <DownloadSettings
            settings={app.generalSettings}
            choices={app.hostChoices}
            onUpdate={app.onUpdateGeneral}
          />
        </section>
      )}
    </div>
  );
}
