import { useState } from 'react';
import { ChevronRight, Plus } from 'lucide-react';
import type { GeneralSettings, HostChoices } from '../../api/settingsApi';
import { ConfirmDialog, ConfirmRequest } from '../../components/modals/ConfirmDialog';
import { SMALL_BUTTON_CLASS } from '../../components/ui/buttonClasses';
import { useFeatures } from '../../hooks/useFeatures';
import { useLibraryChanges } from '../../hooks/useLibraryChanges';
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
  const changes = useLibraryChanges({ usual, onUpdate, onChanged });
  const [question, setQuestion] = useState<ConfirmRequest | null>(null);

  const open = (next: LibraryDraft) => {
    changes.prepare();
    setDraft(next);
  };
  const closeIf = async (done: Promise<boolean>) => {
    if (await done) setDraft(null);
  };

  const askRemove = ({ id, name }: LibraryDraft) =>
    setQuestion({
      title: `Remove ${name}?`,
      message: 'Its titles leave Yotsuba and Jellyfin. The files stay.',
      confirmLabel: 'Remove',
      onConfirm: () => void closeIf(changes.remove(id)),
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
        sources={changes.sources}
        saving={changes.saving}
        error={changes.error}
        onSave={({ inSidebar, ...library }) => void closeIf(changes.save(library, inSidebar))}
        onRemove={askRemove}
        onClose={() => setDraft(null)}
      />
      <ConfirmDialog request={question} onClose={() => setQuestion(null)} />
    </div>
  );
}
