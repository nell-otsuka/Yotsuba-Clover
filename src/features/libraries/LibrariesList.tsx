import { useState } from 'react';
import { ChevronRight, Plus } from 'lucide-react';
import type { CollectionChoices, GeneralSettings, HostChoices } from '../../api/settingsApi';
import { ConfirmDialog, ConfirmRequest } from '../../components/modals/ConfirmDialog';
import { SMALL_BUTTON_CLASS } from '../../components/ui/buttonClasses';
import { useFeatures } from '../../hooks/useFeatures';
import {
  createLibrary,
  getCollectionChoices,
  getGeneralSettings,
  removeLibrary,
  updateLibrary,
} from '../../hooks/useHostAdmin';
import { createCollectionId, EMPTY_COLLECTION } from '../../utils/collections';
import { findDownloadFolder } from './downloadFolder';
import { LibraryDraft, LibraryEditor } from './LibraryEditor';

interface LibrariesListProps {
  choices: HostChoices;
  onUpdate: (patch: Partial<GeneralSettings>) => Promise<boolean>;
  onChanged: () => Promise<void>;
}

const NEW_LIBRARY: LibraryDraft = {
  id: '',
  name: '',
  type: 'tv',
  use: 'normal',
  folders: [],
  inSidebar: true,
};

/** The libraries of Jellyfin. Used by the first setup and by Settings. */
export function LibrariesList({ choices, onUpdate, onChanged }: LibrariesListProps) {
  const { collections: usual } = useFeatures();
  const [draft, setDraft] = useState<LibraryDraft | null>(null);
  const [sources, setSources] = useState<CollectionChoices | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [question, setQuestion] = useState<ConfirmRequest | null>(null);

  const open = (next: LibraryDraft) => {
    setError('');
    setDraft(next);
    // Folders of the download apps can have changed since the last time
    void getCollectionChoices()
      .then(setSources)
      .catch(() => {
        // Optional folder choices stay unavailable until next open
      });
  };

  const run = async (work: () => Promise<unknown>) => {
    setSaving(true);
    setError('');
    try {
      await work();
      await onChanged();
      setDraft(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Not saved');
    } finally {
      setSaving(false);
    }
  };

  const save = ({ id, inSidebar, ...library }: LibraryDraft) =>
    void run(async () => {
      if (id) return updateLibrary(id, library);
      const created = await createLibrary(library);
      if (!inSidebar) return;
      // Another device can have changed them since this page was opened
      const collections = (await getGeneralSettings()).collections ?? usual;
      const pageId = createCollectionId(
        library.name,
        collections.map((c) => c.id)
      );
      const page = {
        ...EMPTY_COLLECTION,
        id: pageId,
        name: library.name.slice(0, 40),
        libraries: [created.id],
        movieFolder: findDownloadFolder(sources?.movieFolders, library.folders),
        seriesFolder: findDownloadFolder(sources?.seriesFolders, library.folders),
      };
      await onUpdate({ collections: [...collections, page] });
    });

  const askRemove = ({ id, name }: LibraryDraft) =>
    setQuestion({
      title: `Remove ${name}?`,
      message: 'Its titles leave Yotsuba and Jellyfin. The files stay.',
      confirmLabel: 'Remove',
      onConfirm: () => void run(() => removeLibrary(id)),
    });

  return (
    <div className="flex flex-col gap-2.5">
      <div>
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-display text-base font-bold text-white">Libraries</h2>
          <button type="button" onClick={() => open(NEW_LIBRARY)} className={SMALL_BUTTON_CLASS}>
            <Plus className="h-3.5 w-3.5" />
            New Library
          </button>
        </div>
        <p className="mt-0.5 text-xs text-zinc-400">Folders with your files</p>
      </div>
      {choices.isJellyfinAway && (
        <p className="text-xs text-amber-300" role="status">
          Jellyfin does not answer
        </p>
      )}
      {choices.libraries.length > 0 && (
        <ul className="flex flex-col divide-y divide-white/[0.06] rounded-xl border border-white/[0.07] bg-white/[0.02]">
          {choices.libraries.map((library) => (
            <li key={library.id}>
              <button
                type="button"
                onClick={() => open({ ...library, inSidebar: false })}
                aria-label={`Edit ${library.name}`}
                className="flex h-12 w-full items-center gap-3 px-4 text-left transition-colors hover:bg-white/[0.03]"
              >
                <span className="min-w-0 flex-1 truncate text-xs font-medium text-zinc-100">
                  {library.name}
                </span>
                {library.use === 'hidden' && (
                  <span className="shrink-0 text-[11px] text-zinc-500">Hidden</span>
                )}
                <ChevronRight className="h-4 w-4 shrink-0 text-zinc-500" />
              </button>
            </li>
          ))}
        </ul>
      )}

      <LibraryEditor
        library={draft}
        libraries={choices.libraries}
        sources={sources}
        saving={saving}
        error={error}
        onSave={save}
        onRemove={askRemove}
        onClose={() => setDraft(null)}
      />
      <ConfirmDialog request={question} onClose={() => setQuestion(null)} />
    </div>
  );
}
