import { useRef } from 'react';
import { X } from 'lucide-react';
import { ModalShell } from '../../components/modals/ModalShell';
import { CLOSE_BUTTON_CLASS } from '../../components/ui/buttonClasses';
import { CollectionIcon } from '../../components/ui/CollectionIcon';
import { ToggleSwitch } from '../../components/ui/ToggleSwitch';
import { usePresence } from '../../hooks/usePresence';
import { MediaItem } from '../../types';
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
  const { mounted, closing } = usePresence(Boolean(item), 140);
  if (!shown || !mounted) return null;
  return (
    <ModalShell
      mounted={mounted}
      closing={closing}
      onClose={onClose}
      ariaLabel="Collections"
      backdropClassName="items-center justify-center p-4"
      panelClassName="flex max-h-[85dvh] w-full max-w-sm flex-col gap-4 rounded-2xl border border-white/15 bg-[#111117] p-5 shadow-2xl"
    >
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-display text-lg font-bold text-white">Collections</h2>
          <p className="truncate text-xs text-zinc-400">{shown.title}</p>
        </div>
        <button type="button" onClick={onClose} aria-label="Close" className={CLOSE_BUTTON_CLASS}>
          <X className="h-4 w-4" />
        </button>
      </div>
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
    </ModalShell>
  );
}
