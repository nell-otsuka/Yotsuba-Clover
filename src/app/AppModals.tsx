import { ArtworkPickerModal } from '../components/modals/ArtworkPickerModal';
import { CommandPalette } from '../components/modals/CommandPalette';
import { ConfirmDialog } from '../components/modals/ConfirmDialog';
import { ReleasePickerModal } from '../components/modals/ReleasePickerModal';
import { RewatchDialog } from '../components/modals/RewatchDialog';
import { SubtitlesModal } from '../components/modals/SubtitlesModal';
import { TitleLinkDialog } from '../components/modals/TitleLinkDialog';
import { UpdateDialog } from '../components/modals/UpdateDialog';
import { ToastStack } from '../components/ui/ToastStack';
import { TitleCollectionsDialog } from '../features/collections/TitleCollectionsDialog';
import type { AppController } from '../hooks/useAppController';
import type { UserAccount } from '../types';

interface AppModalsProps {
  controller: AppController;
  currentUser: UserAccount;
}

/** Renders global pickers, dialogs, command palette, update prompt, and toast stack. */
export function AppModals({ controller, currentUser }: AppModalsProps) {
  const { data, modals, nav, watch, itemActions, router, desktopUpdate, notify, toasts, dismiss } =
    controller;

  return (
    <>
      <ReleasePickerModal
        request={modals.releaseRequest}
        downloads={data.downloads.downloads}
        freeGB={data.downloads.freeGB}
        onClose={() => modals.setReleaseRequest(null)}
        onPick={itemActions.handlePickRelease}
      />

      <ArtworkPickerModal
        item={modals.artworkItem}
        onClose={() => modals.setArtworkItem(null)}
        onApplied={itemActions.handleArtworkApplied}
        onFailed={(target, reason) =>
          notify('Could Not Change Artwork', `${target.title}: ${reason}`, 'warning')
        }
      />

      <TitleCollectionsDialog
        item={modals.collectionsItem}
        collections={data.allCollections}
        saving={data.general.saving}
        onSave={(collections) => void data.general.updateSettings({ collections })}
        onClose={() => modals.setCollectionsItem(null)}
      />

      <TitleLinkDialog
        item={modals.linkItem}
        onClose={() => modals.setLinkItem(null)}
        onChanged={(item) =>
          void data.library.refreshLibrary().then(() => data.library.loadItemDetail(item))
        }
      />

      <SubtitlesModal
        request={modals.subtitlesRequest}
        onClose={() => modals.setSubtitlesRequest(null)}
        onChanged={modals.bumpSubtitlesVersion}
        onAskConfirm={modals.setConfirmRequest}
        onFailed={(target, reason) =>
          notify('Could Not Change Subtitles', `${target.title}: ${reason}`, 'warning')
        }
      />

      <CommandPalette
        open={modals.searchOpen}
        canViewAdmin={data.accounts.canViewAdmin}
        items={data.items}
        onClose={() => modals.setSearchOpen(false)}
        onOpenItem={nav.openItem}
      />

      <ConfirmDialog request={modals.confirmRequest} onClose={() => modals.setConfirmRequest(null)} />

      <RewatchDialog
        request={modals.rewatchRequest}
        aniListSyncs={currentUser.anilistConnected && currentUser.anilistAutoSync}
        onJustPlay={({ item, inMpv, season }) =>
          watch.watchItem(
            item,
            item.episodes?.find((e) => e.downloaded && (e.season ?? 1) === season)?.number,
            season,
            inMpv
          )
        }
        onStart={({ item, inMpv }, seasons) =>
          void data.library.changeRewatch(item, seasons).then((started) => {
            if (started) {
              watch.watchItem(started, started.resumeEpisode, started.resumeSeason, inMpv);
            }
          })
        }
        onNotify={notify}
        onClose={() => modals.setRewatchRequest(null)}
      />

      <UpdateDialog update={desktopUpdate} watching={router.route.kind === 'watch'} />

      <ToastStack toasts={toasts} onDismiss={dismiss} />
    </>
  );
}
