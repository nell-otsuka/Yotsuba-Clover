import { useEffect, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, Plus } from 'lucide-react';
import type { CollectionChoices, GeneralSettings, HostChoices } from '../../api/settingsApi';
import { ConfirmDialog, ConfirmRequest } from '../../components/modals/ConfirmDialog';
import { SMALL_BUTTON_CLASS } from '../../components/ui/buttonClasses';
import { CollectionIcon } from '../../components/ui/CollectionIcon';
import { useFeatures } from '../../hooks/useFeatures';
import { getCollectionChoices } from '../../hooks/useHostAdmin';
import type { MediaItem, UserAccount } from '../../types';
import {
  Collection,
  createCollectionId,
  EMPTY_COLLECTION,
  isInCollection,
} from '../../utils/collections';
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
  const [showsAllLeft, setShowsAllLeft] = useState(false);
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
        {collections.map((collection, index) => {
          const viewers = describeViewers(collection);
          return (
            <li key={collection.id} className="flex h-16 items-center pr-2">
              <button
                type="button"
                onClick={() => setDraft(collection)}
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
                      {counts[index] === 0 && choices.isScanning
                        ? 'Looking for titles'
                        : `${counts[index]} ${counts[index] === 1 ? 'title' : 'titles'}`}
                    </span>
                    {viewers && <span className="text-zinc-400">{viewers}</span>}
                  </span>
                </span>
              </button>
              <button
                type="button"
                disabled={saving || index === 0}
                onClick={() => move(index, -1)}
                aria-label={`Move ${collection.name} up`}
                className={MOVE_BUTTON}
              >
                <ArrowUp className="h-4 w-4" />
              </button>
              <button
                type="button"
                disabled={saving || index === collections.length - 1}
                onClick={() => move(index, 1)}
                aria-label={`Move ${collection.name} down`}
                className={MOVE_BUTTON}
              >
                <ArrowDown className="h-4 w-4" />
              </button>
            </li>
          );
        })}
      </ul>

      {left.length > 0 && (
        <p className="text-[11px] text-zinc-500">
          {`In no collection: ${(showsAllLeft ? left : left.slice(0, 3))
            .map((item) => item.title)
            .join(', ')} `}
          {!showsAllLeft && left.length > 3 && (
            <button
              type="button"
              onClick={() => setShowsAllLeft(true)}
              className="font-medium text-zinc-300 transition-colors hover:text-white pointer-coarse:-my-2 pointer-coarse:py-2"
            >
              and {left.length - 3} more
            </button>
          )}
        </p>
      )}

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
