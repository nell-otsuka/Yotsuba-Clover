import { useArtworkPicker } from '../../hooks/useArtworkPicker';
import type { ArtworkUpdatedPayload } from '../../hooks/useArtworkPicker';
import { useLatchedPresence } from '../../hooks/usePresence';
import type { MediaItem } from '../../types';
import { ArtworkGrid, ArtworkTabSwitch, ArtworkToolbar } from './ArtworkPickerParts';
import { MediaPickerHeader, MediaPickerModal } from './MediaPickerModal';

interface ArtworkPickerModalProps {
  item: MediaItem | null;
  onClose: () => void;
  onApplied: (item: MediaItem, updated: ArtworkUpdatedPayload) => void;
  /** Something went wrong after this was closed. */
  onFailed: (item: MediaItem, reason: string) => void;
}

export function ArtworkPickerModal({ item, onClose, onApplied, onFailed }: ArtworkPickerModalProps) {
  const { shown, mounted, closing } = useLatchedPresence(item, 140);
  if (!shown) return null;

  return (
    <MediaPickerModal
      mounted={mounted}
      closing={closing}
      onClose={onClose}
      titleId="artwork-picker-title"
      wide
    >
      <ArtworkPicker
        key={shown.id}
        item={shown}
        onClose={onClose}
        onApplied={onApplied}
        onFailed={onFailed}
      />
    </MediaPickerModal>
  );
}

function ArtworkPicker({
  item,
  onClose,
  onApplied,
  onFailed,
}: ArtworkPickerModalProps & { item: MediaItem }) {
  const state = useArtworkPicker({ item, onApplied, onFailed });

  return (
    <>
      <MediaPickerHeader
        item={item}
        titleId="artwork-picker-title"
        subtitle={<p className="truncate text-xs text-zinc-400">Change Artwork</p>}
        desktopControls={
          <ArtworkTabSwitch tab={state.tab} onChange={state.setTab} className="hidden sm:flex" />
        }
        mobileControls={
          <ArtworkTabSwitch
            tab={state.tab}
            onChange={state.setTab}
            className="mt-3 grid w-full grid-cols-2 sm:hidden"
          />
        }
        flush
        onClose={onClose}
      />

      <div className="min-h-0 flex-1 overflow-y-auto [scrollbar-gutter:stable] p-4 sm:p-5 pointer-fine:sm:pr-3.5">
        <ArtworkToolbar
          search={{
            text: state.searchText,
            onChange: state.setSearchText,
            onClear: state.clearSearch,
          }}
          providers={state.providers}
          languages={state.languages}
          selectedProvider={state.selectedProvider}
          selectedLanguage={state.selectedLanguage}
          upload={{
            uploading: state.uploading,
            busy: Boolean(state.applyingUrl),
            fileInputRef: state.fileInputRef,
            onFileChange: state.handleFileChange,
          }}
          onSelectProvider={state.setSelectedProvider}
          onSelectLanguage={state.setSelectedLanguage}
        />

        {state.error && (
          <p
            role="alert"
            className="mb-4 rounded-xl border border-amber-400/25 bg-amber-500/10 px-3 py-2 text-xs text-amber-200"
          >
            {state.error}
          </p>
        )}

        <ArtworkGrid
          tab={state.tab}
          loading={state.loading}
          error={state.error}
          totalCount={state.images.length}
          items={state.filtered}
          applyingUrl={state.applyingUrl}
          uploading={state.uploading}
          onResetFilters={state.resetFilters}
          onApply={(img) => void state.applyRemote(img)}
        />
      </div>
    </>
  );
}
