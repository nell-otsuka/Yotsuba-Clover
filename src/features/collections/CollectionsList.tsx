import { useEffect, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, Plus } from 'lucide-react';
import type { CollectionChoices, GeneralSettings, HostChoices } from '../../api/settingsApi';
import { ConfirmDialog } from '../../components/modals/ConfirmDialog';
import type { ConfirmRequest } from '../../components/modals/ConfirmDialog';
import { SMALL_BUTTON_CLASS } from '../../components/ui/buttonClasses';
import { CollectionIcon } from '../../components/ui/CollectionIcon';
import { useFeatures } from '../../hooks/useFeatures';
import { getCollectionChoices } from '../../hooks/useHostAdmin';
import type { MediaItem, UserAccount } from '../../types';
import type { Collection } from '../../utils/collections';
import { createCollectionId, EMPTY_COLLECTION, isInCollection } from '../../utils/collections';
import { getLibraryItems } from '../../utils/mediaFilters';
import { CollectionEditor } from './CollectionEditor';

interface CollectionsListProps {
  settings: GeneralSettings;
  choices: HostChoices;
  items: MediaItem[];
  accounts: UserAccount[];
  saving: boolean;
  onUpdate: (patch: Partial<GeneralSettings>) => Promise<boolean>;
}

const MOVE_BUTTON =
  'flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-zinc-400 transition-colors hover:bg-white/[0.08] hover:text-white disabled:pointer-events-none disabled:opacity-25';

function describeViewers({ shownTo }: Collection): string {
  if (!shownTo) return '';
  if (shownTo.length === 0) return 'Nobody';
  return `${shownTo.length} ${shownTo.length === 1 ? 'person' : 'people'}`;
}

interface CollectionListRowProps {
  collection: Collection;
  count: number;
  isScanning: boolean;
  isFirst: boolean;
  isLast: boolean;
  saving: boolean;
  onEdit: () => void;
  onMove: (by: number) => void;
}

function CollectionListRow({
  collection,
  count,
  isScanning,
  isFirst,
  isLast,
  saving,
  onEdit,
  onMove,
}: CollectionListRowProps) {
  const viewers = describeViewers(collection);
  return (
    <li className="flex h-16 items-center pr-2">
      <button
        type="button"
        onClick={onEdit}
        aria-label={`Edit ${collection.name}`}
        className="flex h-full min-w-0 flex-1 items-center gap-3 pl-4 text-left transition-colors hover:bg-white/[0.03]"
      >
        <CollectionIcon
          name={collection.icon}
          className="h-[18px] w-[18px] shrink-0 text-zinc-400"
        />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-xs font-medium text-zinc-100">
            {collection.name}
          </span>
          <span className="mt-0.5 flex gap-3 text-[11px] text-zinc-500">
            <span>
              {count === 0 && isScanning
                ? 'Looking for titles'
                : `${count} ${count === 1 ? 'title' : 'titles'}`}
            </span>
            {viewers && <span className="text-zinc-400">{viewers}</span>}
          </span>
        </span>
      </button>
      <button
        type="button"
        disabled={saving || isFirst}
        onClick={() => onMove(-1)}
        aria-label={`Move ${collection.name} up`}
        className={MOVE_BUTTON}
      >
        <ArrowUp className="h-4 w-4" />
      </button>
      <button
        type="button"
        disabled={saving || isLast}
        onClick={() => onMove(1)}
        aria-label={`Move ${collection.name} down`}
        className={MOVE_BUTTON}
      >
        <ArrowDown className="h-4 w-4" />
      </button>
    </li>
  );
}

function UnassignedTitlesNote({ items }: { items: MediaItem[] }) {
  const [showsAll, setShowsAll] = useState(false);
  if (items.length === 0) return null;
  const shown = showsAll ? items : items.slice(0, 3);
  return (
    <p className="text-[11px] text-zinc-500">
      {`In no collection: ${shown.map((item) => item.title).join(', ')} `}
      {!showsAll && items.length > 3 && (
        <button
          type="button"
          onClick={() => setShowsAll(true)}
          className="font-medium text-zinc-300 transition-colors hover:text-white pointer-coarse:-my-2 pointer-coarse:py-2"
        >
          and {items.length - 3} more
        </button>
      )}
    </p>
  );
}

/** The pages of the app that hold titles. Used by the first setup and by Settings. */
export function CollectionsList({
  settings,
  choices,
  items,
  accounts,
  saving,
  onUpdate,
}: CollectionsListProps) {
  const { collections: usual } = useFeatures();
  const collections = settings.collections ?? usual;
  const [draft, setDraft] = useState<Collection | null>(null);
  const [sources, setSources] = useState<CollectionChoices | null>(null);
  const [question, setQuestion] = useState<ConfirmRequest | null>(null);

  useEffect(() => {
    void getCollectionChoices()
      .then(setSources)
      .catch(() => {
        // Optional sources stay unavailable until next load
      });
  }, []);

  const titles = useMemo(() => getLibraryItems(items), [items]);
  const counts = useMemo(
    () => collections.map((c) => titles.filter((item) => isInCollection(item, c)).length),
    [collections, titles]
  );
  const left = useMemo(
    () => titles.filter((item) => !collections.some((c) => isInCollection(item, c))),
    [collections, titles]
  );

  const move = (index: number, by: number) => {
    const next = [...collections];
    [next[index], next[index + by]] = [next[index + by], next[index]];
    void onUpdate({ collections: next });
  };

  const save = async ({ id, ...rest }: Collection) => {
    const saved = await onUpdate({
      collections: id
        ? collections.map((c) => (c.id === id ? { id, ...rest } : c))
        : [
            ...collections,
            {
              id: createCollectionId(
                rest.name,
                collections.map((c) => c.id)
              ),
              ...rest,
            },
          ],
    });
    if (saved) setDraft(null);
  };

  const askDelete = (collection: Collection) =>
    setQuestion({
      title: `Delete ${collection.name}?`,
      message: 'Its titles and files stay.',
      confirmLabel: 'Delete',
      onConfirm: () => {
        setDraft(null);
        void onUpdate({ collections: collections.filter((c) => c.id !== collection.id) });
      },
    });

  const askReset = () =>
    setQuestion({
      title: 'Reset Collections?',
      message:
        'Anime, Movies and TV Shows come back as they were, and all others go away. Titles and files stay.',
      confirmLabel: 'Reset',
      onConfirm: () => void onUpdate({ collections: null }),
    });

  return (
    <div className="flex flex-col gap-2.5">
      <div>
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-display text-base font-bold text-white">Collections</h2>
          <div className="flex gap-2">
            {settings.collections && (
              <button
                type="button"
                disabled={saving}
                onClick={askReset}
                className={SMALL_BUTTON_CLASS}
              >
                Reset
              </button>
            )}
            <button
              type="button"
              disabled={saving}
              onClick={() => setDraft({ id: '', ...EMPTY_COLLECTION })}
              className={SMALL_BUTTON_CLASS}
            >
              <Plus className="h-3.5 w-3.5 max-[380px]:hidden" />
              New Collection
            </button>
          </div>
        </div>
        <p className="mt-0.5 text-xs text-zinc-400">The pages in the sidebar</p>
      </div>

      <ul className="flex flex-col divide-y divide-white/[0.06] rounded-xl border border-white/[0.07] bg-white/[0.02]">
        {collections.map((collection, index) => (
          <CollectionListRow
            key={collection.id}
            collection={collection}
            count={counts[index]}
            isScanning={choices.isScanning}
            isFirst={index === 0}
            isLast={index === collections.length - 1}
            saving={saving}
            onEdit={() => setDraft(collection)}
            onMove={(by) => move(index, by)}
          />
        ))}
      </ul>

      <UnassignedTitlesNote items={left} />

      <CollectionEditor
        collection={draft}
        titles={titles}
        libraries={choices.libraries}
        sources={sources}
        accounts={accounts}
        saving={saving}
        onSave={(next) => void save(next)}
        onDelete={collections.length > 1 ? askDelete : undefined}
        onClose={() => setDraft(null)}
      />
      <ConfirmDialog request={question} onClose={() => setQuestion(null)} />
    </div>
  );
}
