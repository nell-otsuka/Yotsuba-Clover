import { useRef } from 'react';
import { X } from 'lucide-react';
import { ModalShell } from '../../components/modals/ModalShell';
import { CLOSE_BUTTON_CLASS } from '../../components/ui/buttonClasses';
import { CollectionIcon } from '../../components/ui/CollectionIcon';
import { OVERLAY_HEADER_CLASS, OVERLAY_TITLE_CLASS } from '../../components/ui/overlayClasses';
import { ToggleSwitch } from '../../components/ui/ToggleSwitch';
import { usePresence } from '../../hooks/usePresence';
import type { MediaItem } from '../../types';
import { Collection, isInCollection, setInCollection } from '../../utils/collections';

interface TitleCollectionsDialogProps {
  /** Null while it is closed. */
  item: MediaItem | null;
  collections: Collection[];
  saving: boolean;
  onSave: (collections: Collection[]) => void;
  onClose: () => void;
}

/** Puts one title in or takes it out of collections, from its own page. */
export function TitleCollectionsDialog({
  item,
  collections,
  saving,
  onSave,
  onClose,
}: TitleCollectionsDialogProps) {
  const lastItemRef = useRef(item);
  if (item) lastItemRef.current = item;
  const shown = item ?? lastItemRef.current;
  const { mounted, closing } = usePresence(Boolean(item), 180);
  if (!shown || !mounted) return null;
  return (
    <ModalShell
      mounted={mounted}
      closing={closing}
      onClose={onClose}
      variant="sheet"
      ariaLabel="Collections"
      panelClassName="flex max-h-[85dvh] w-full flex-col sm:max-w-sm"
    >
      <div className={`${OVERLAY_HEADER_CLASS} pt-3 pb-3 pr-3.5`}>
        <div className="min-w-0 flex-1">
          <h2 className={OVERLAY_TITLE_CLASS}>Collections</h2>
          <p className="truncate text-xs text-zinc-400">{shown.title}</p>
        </div>
        <button type="button" onClick={onClose} aria-label="Close" className={CLOSE_BUTTON_CLASS}>
          <X className="h-4 w-4" />
        </button>
      </div>
      <div className="flex min-h-0 flex-1 flex-col p-4 sm:p-5">
        <div className="flex min-h-0 flex-col divide-y divide-white/[0.06] overflow-y-auto rounded-xl border border-white/[0.07] bg-white/[0.02]">
          {collections.map((collection) => (
            <div key={collection.id} className="flex h-14 shrink-0 items-center gap-3 px-4">
              <CollectionIcon name={collection.icon} className="h-4 w-4 shrink-0 text-zinc-400" />
              <span className="min-w-0 flex-1 truncate text-xs text-zinc-200">{collection.name}</span>
              <ToggleSwitch
                checked={isInCollection(shown, collection)}
                disabled={saving}
                onChange={(isIn) =>
                  onSave(
                    collections.map((c) =>
                      c.id === collection.id ? setInCollection(shown, c, isIn) : c
                    )
                  )
                }
                ariaLabel={collection.name}
              />
            </div>
          ))}
        </div>
      </div>
    </ModalShell>
  );
}
