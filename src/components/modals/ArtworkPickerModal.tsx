import { useRef } from 'react';
import { X } from 'lucide-react';
import { useArtworkPickerState } from '../../hooks/useArtworkPickerState';
import type { ArtworkUpdatedPayload } from '../../hooks/useArtworkPickerState';
import { usePresence } from '../../hooks/usePresence';
import type { MediaItem } from '../../types';
import { CLOSE_BUTTON_CLASS } from '../ui/buttonClasses';
import { MediaImage } from '../ui/MediaImage';
import { ArtworkGrid, ArtworkTabSwitch, ArtworkToolbar } from './ArtworkPickerParts';
import { ModalShell } from './ModalShell';

interface ArtworkPickerModalProps {
  item: MediaItem | null;
  onClose: () => void;
  onApplied: (item: MediaItem, updated: ArtworkUpdatedPayload) => void;
  /** Something went wrong after this was closed. */
  onFailed: (item: MediaItem, reason: string) => void;
}

export function ArtworkPickerModal({ item, onClose, onApplied, onFailed }: ArtworkPickerModalProps) {
  const lastItem = useRef(item);
  if (item) lastItem.current = item;
  const { mounted, closing } = usePresence(Boolean(item), 140);
  if (!lastItem.current) return null;

  return (
    <ModalShell
      mounted={mounted}
      closing={closing}
      onClose={onClose}
      variant="fullscreen"
      ariaIds={{ labelledBy: 'artwork-picker-title' }}
      panelClassName="flex h-full w-full max-w-4xl flex-col overflow-hidden border-white/15 bg-surface-elevated shadow-2xl sm:h-[min(88dvh,800px)] sm:rounded-2xl sm:border"
    >
      <ArtworkPicker
        key={lastItem.current.id}
        item={lastItem.current}
        onClose={onClose}
        onApplied={onApplied}
        onFailed={onFailed}
      />
    </ModalShell>
  );
}

function ArtworkPicker({
  item,
  onClose,
  onApplied,
  onFailed,
}: ArtworkPickerModalProps & { item: MediaItem }) {
  const state = useArtworkPickerState({ item, onApplied, onFailed });

  return (
    <>
      <header className="px-4 pt-3.5 sm:px-5">
        <div className="flex items-center gap-3">
          <MediaImage
            src={item.poster}
            className="h-12 w-8 shrink-0 rounded-md border border-white/10"
          />
          <div className="min-w-0 flex-1">
            <h2
              id="artwork-picker-title"
              className="truncate font-display text-base font-bold text-white"
            >
              {item.title}
            </h2>
            <p className="truncate text-xs text-zinc-400">Change Artwork</p>
          </div>
          <ArtworkTabSwitch tab={state.tab} onChange={state.setTab} className="hidden sm:flex" />
          <button type="button" onClick={onClose} aria-label="Close" className={CLOSE_BUTTON_CLASS}>
            <X className="h-4 w-4" />
          </button>
        </div>
        <ArtworkTabSwitch
          tab={state.tab}
          onChange={state.setTab}
          className="mt-3 grid w-full grid-cols-2 sm:hidden"
        />
      </header>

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
