import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import type { CollectionChoices, MediaLibrary } from '../../api/settingsApi';
import { EditorSheetModal } from '../../components/modals/EditorSheetModal';
import { CLOSE_BUTTON_CLASS } from '../../components/ui/buttonClasses';
import { COLLECTION_ICONS, CollectionIcon } from '../../components/ui/CollectionIcon';
import { OVERLAY_HEADER_CLASS, OVERLAY_TITLE_CLASS } from '../../components/ui/overlayClasses';
import { useFeatures } from '../../hooks/useFeatures';
import { getBoxSetTitles } from '../../hooks/useHostAdmin';
import type { MediaItem, UserAccount } from '../../types';
import type { Collection } from '../../utils/collections';
import { Chips, INPUT_CLASS, LIST_CLASS, RuleRow } from './CollectionRuleInputs';
import { CollectionAccessSection, CollectionRulesSection } from './CollectionRulesSection';
import { TitlePicker } from './CollectionTitlePicker';

interface CollectionEditorProps {
  /** Null while it is closed. A new one has no id yet. */
  collection: Collection | null;
  titles: MediaItem[];
  libraries: MediaLibrary[];
  /** Null while they load. */
  sources: CollectionChoices | null;
  accounts: UserAccount[];
  saving: boolean;
  onSave: (collection: Collection) => void;
  onDelete?: (collection: Collection) => void;
  onClose: () => void;
}

export function CollectionEditor({ collection, onClose, ...rest }: CollectionEditorProps) {
  return (
    <EditorSheetModal
      value={collection}
      ariaLabel={(shown) => (shown.id ? `Edit ${shown.name}` : 'New Collection')}
      discardMessage="What you changed in this collection is not saved yet."
      saving={rest.saving}
      onClose={onClose}
      panelClassName="flex max-h-[92dvh] w-full max-w-xl flex-col sm:max-h-[85dvh]"
    >
      {({ shown, onClose: askClose, onEdited }) => (
        <EditorBody
          key={shown.id}
          collection={shown}
          onClose={askClose}
          onEdited={onEdited}
          {...rest}
        />
      )}
    </EditorSheetModal>
  );
}

function CollectionIconPicker({
  activeIcon,
  onSelect,
}: {
  activeIcon: string;
  onSelect: (icon: string) => void;
}) {
  return (
    <div role="group" aria-label="Icon" className="grid grid-cols-8 gap-1.5 sm:grid-cols-12">
      {COLLECTION_ICONS.map((name) => {
        const active = activeIcon === name;
        return (
          <button
            key={name}
            type="button"
            aria-label={name}
            aria-pressed={active}
            onClick={() => onSelect(name)}
            className={`flex aspect-square items-center justify-center rounded-lg transition-colors ${
              active
                ? 'bg-accent text-accent-fg'
                : 'bg-white/[0.04] text-zinc-400 hover:bg-white/[0.1] hover:text-white'
            }`}
          >
            <CollectionIcon name={name} className="h-4 w-4" />
          </button>
        );
      })}
    </div>
  );
}

function CopyBoxSetRow({
  boxSets,
  isOpen,
  copyError,
  onToggle,
  onCopy,
}: {
  boxSets: { id: string; name: string }[];
  isOpen: boolean;
  copyError: string;
  onToggle: () => void;
  onCopy: (id: string) => void;
}) {
  return (
    <div className={LIST_CLASS}>
      <RuleRow title="Copy From Jellyfin" value="" isOpen={isOpen} onToggle={onToggle}>
        <div className="flex flex-col gap-3">
          <Chips
            options={boxSets.map(({ id, name }) => ({ value: id, label: name }))}
            chosen={[]}
            onChange={([id]) => onCopy(id)}
          />
          <p className={copyError ? 'text-xs text-red-300' : 'text-[11px] text-zinc-500'}>
            {copyError || 'Adds the titles of a collection you made there.'}
          </p>
        </div>
      </RuleRow>
    </div>
  );
}

function EditorBody({
  collection,
  titles,
  libraries,
  sources,
  accounts,
  saving,
  onSave,
  onDelete,
  onClose,
  onEdited,
}: CollectionEditorProps & {
  collection: Collection;
  onEdited: (isEdited: boolean) => void;
}) {
  const { categories } = useFeatures();
  const [draft, setDraft] = useState(collection);
  useEffect(() => {
    onEdited(JSON.stringify(draft) !== JSON.stringify(collection));
    return () => onEdited(false);
  });
  const [openRow, setOpenRow] = useState<string | null>(null);
  const [copyError, setCopyError] = useState('');
  const boxSets = sources?.boxSets ?? [];

  const copyBoxSet = async (id: string) => {
    setCopyError('');
    try {
      const { titles: added } = await getBoxSetTitles(id);
      const name = boxSets.find((set) => set.id === id)?.name ?? '';
      setDraft((shown) => ({
        ...shown,
        name: shown.name || name.slice(0, 40),
        added: [...new Set([...shown.added, ...added])],
      }));
      setOpenRow(null);
    } catch (err) {
      setCopyError(err instanceof Error ? err.message : 'Could not copy it');
    }
  };

  const change = (patch: Partial<Collection>) => setDraft((shown) => ({ ...shown, ...patch }));
  const toggleRow = (id: string) => setOpenRow((open) => (open === id ? null : id));

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSave({ ...draft, name: draft.name.trim() });
      }}
      autoComplete="off"
      className="flex min-h-0 flex-1 flex-col"
    >
      <div className={`${OVERLAY_HEADER_CLASS} pt-3 pb-3 pr-3.5`}>
        <h2 className={OVERLAY_TITLE_CLASS}>
          {collection.id ? 'Edit Collection' : 'New Collection'}
        </h2>
        <button type="button" onClick={onClose} aria-label="Close" className={CLOSE_BUTTON_CLASS}>
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto p-5">
        <div className="flex flex-col gap-3">
          <input
            aria-label="Name"
            placeholder="Name"
            maxLength={40}
            value={draft.name}
            onChange={(e) => change({ name: e.target.value })}
            data-lpignore="true"
            className={INPUT_CLASS}
          />
          <CollectionIconPicker
            activeIcon={draft.icon}
            onSelect={(icon) => change({ icon })}
          />
        </div>

        <CollectionRulesSection
          draft={draft}
          collection={collection}
          titles={titles}
          libraries={libraries}
          categories={categories}
          openRow={openRow}
          onToggleRow={toggleRow}
          onChange={change}
        />

        {boxSets.length > 0 && (
          <CopyBoxSetRow
            boxSets={boxSets}
            isOpen={openRow === 'copy'}
            copyError={copyError}
            onToggle={() => toggleRow('copy')}
            onCopy={(id) => void copyBoxSet(id)}
          />
        )}

        <TitlePicker draft={draft} titles={titles} onChange={setDraft} />

        <CollectionAccessSection
          draft={draft}
          sources={sources}
          accounts={accounts}
          openRow={openRow}
          onToggleRow={toggleRow}
          onChange={change}
        />
      </div>

      <div
        className={`grid gap-2 border-t border-white/[0.08] p-4 ${collection.id && onDelete ? 'grid-cols-2' : 'grid-cols-1'}`}
      >
        {collection.id && onDelete && (
          <button
            type="button"
            disabled={saving}
            onClick={() => onDelete(collection)}
            className="h-11 rounded-xl border border-white/10 bg-white/[0.04] px-4 text-sm font-medium text-zinc-300 transition-colors hover:border-red-400/35 hover:bg-red-500/15 hover:text-red-200 disabled:opacity-50"
          >
            Delete
          </button>
        )}
        <button
          type="submit"
          disabled={saving || !draft.name.trim()}
          className="bg-accent text-accent-fg h-11 rounded-xl px-4 text-sm font-semibold transition-opacity disabled:opacity-50"
        >
          {collection.id ? 'Save' : 'Create'}
        </button>
      </div>
    </form>
  );
}
