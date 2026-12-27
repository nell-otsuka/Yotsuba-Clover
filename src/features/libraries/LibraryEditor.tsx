import { useRef, useState } from 'react';
import { Folder, Plus, Trash2, X } from 'lucide-react';
import { CollectionChoices, LibraryUse, MediaLibrary } from '../../api/settingsApi';
import { ConfirmDialog, ConfirmRequest } from '../../components/modals/ConfirmDialog';
import { ModalShell } from '../../components/modals/ModalShell';
import { CLOSE_BUTTON_CLASS, SMALL_BUTTON_CLASS } from '../../components/ui/buttonClasses';
import { SelectMenu } from '../../components/ui/SelectMenu';
import { SettingRow } from '../../components/ui/SettingRow';
import { ToggleSwitch } from '../../components/ui/ToggleSwitch';
import { useFeatures } from '../../hooks/useFeatures';
import { usePresence } from '../../hooks/usePresence';
import { findDownloadFolder } from './downloadFolder';
import { FolderPicker } from './FolderPicker';

/** A new one has no id yet. */
export interface LibraryDraft extends MediaLibrary {
  /** Also makes a page for it. Only asked for a new one. */
  inSidebar: boolean;
}

interface LibraryEditorProps {
  /** Null while it is closed. */
  library: LibraryDraft | null;
  libraries: MediaLibrary[];
  /** Null while they load. */
  sources: CollectionChoices | null;
  saving: boolean;
  error: string;
  onSave: (library: LibraryDraft) => void;
  onRemove: (library: LibraryDraft) => void;
  onClose: () => void;
}

interface Content {
  label: string;
  type: MediaLibrary['type'];
  use: LibraryUse;
}

/** What it holds, as one choice instead of a type and a use. */
const CONTENTS: Record<string, Content> = {
  tv: { label: 'TV Shows', type: 'tv', use: 'normal' },
  movies: { label: 'Movies', type: 'movies', use: 'normal' },
  mixed: { label: 'Movies & TV Shows', type: 'mixed', use: 'normal' },
  'anime-tv': { label: 'Anime Series', type: 'tv', use: 'anime' },
  'anime-movies': { label: 'Anime Movies', type: 'movies', use: 'anime' },
  'anime-mixed': { label: 'Anime Series & Movies', type: 'mixed', use: 'anime' },
};

/** Jellyfin never changes the type of a library, so one that exists offers less. */
function listContents({ id, type }: MediaLibrary): [string, Content][] {
  const all = Object.entries(CONTENTS);
  if (!id) return all;
  return [
    ...all.filter(([, content]) => content.type === type),
    ['hidden', { label: 'Hidden in Yotsuba', type, use: 'hidden' }],
  ];
}

const INPUT =
  'h-10 w-full min-w-0 rounded-xl border border-white/10 bg-black/45 px-3 text-sm text-white placeholder:text-zinc-600 outline-none focus:border-white/25';
const LIST =
  'flex flex-col divide-y divide-white/[0.06] rounded-xl border border-white/[0.07] bg-white/[0.02]';

export function LibraryEditor({ library, onClose, ...rest }: LibraryEditorProps) {
  const lastRef = useRef(library);
  if (library) lastRef.current = library;
  const { mounted, closing } = usePresence(Boolean(library), 140);
  const shown = library ?? lastRef.current;
  const isEditedRef = useRef(false);
  const [question, setQuestion] = useState<ConfirmRequest | null>(null);
  if (!shown || !mounted) return null;
  const askClose = () => {
    if (rest.saving) return;
    if (!isEditedRef.current) return onClose();
    setQuestion({
      title: 'Discard Changes?',
      message: 'What you changed in this library is not saved yet.',
      confirmLabel: 'Discard',
      cancelLabel: 'Cancel',
      onConfirm: onClose,
    });
  };
  return (
    <>
      <ModalShell
        mounted={mounted}
        closing={closing}
        onClose={askClose}
        ariaLabel={shown.id ? `Edit ${shown.name}` : 'New Library'}
        backdropClassName="items-end justify-center sm:items-center sm:p-4"
        panelClassName="flex max-h-[92dvh] w-full max-w-md flex-col rounded-t-2xl border border-white/15 bg-[#111117] shadow-2xl sm:max-h-[85dvh] sm:rounded-2xl"
      >
        <EditorBody
          key={shown.id}
          library={shown}
          onClose={askClose}
          onEdited={(isEdited) => (isEditedRef.current = isEdited)}
          {...rest}
        />
      </ModalShell>
      <ConfirmDialog request={question} onClose={() => setQuestion(null)} />
    </>
  );
}

function EditorBody({
  library,
  libraries,
  sources,
  saving,
  error,
  onSave,
  onRemove,
  onClose,
  onEdited,
}: LibraryEditorProps & { library: LibraryDraft; onEdited: (isEdited: boolean) => void }) {
  const [draft, setDraft] = useState(library);
  const [isPicking, setIsPicking] = useState(false);
  const change = (patch: Partial<LibraryDraft>) => {
    const next = { ...draft, ...patch };
    setDraft(next);
    onEdited(JSON.stringify(next) !== JSON.stringify(library));
  };
  const contents = listContents(library);
  const content = contents.find(([, c]) => c.type === draft.type && c.use === draft.use);

  const { canDownload } = useFeatures();
  const missingIn =
    !library.id && sources && draft.folders.length > 0
      ? [
          draft.type !== 'tv' &&
            canDownload('movie') &&
            !findDownloadFolder(sources.movieFolders, draft.folders) &&
            'Radarr',
          draft.type !== 'movies' &&
            canDownload('tv') &&
            !findDownloadFolder(sources.seriesFolders, draft.folders) &&
            'Sonarr',
        ]
          .filter(Boolean)
          .join(' and ')
      : '';

  if (isPicking) {
    return (
      <FolderPicker
        near={(libraries.find(({ type }) => type === draft.type) ?? libraries[0])?.folders[0]}
        libraries={libraries.filter(({ id }) => id !== library.id)}
        chosen={draft.folders}
        onPick={(path) => {
          change({ folders: [...draft.folders, path] });
          setIsPicking(false);
        }}
        onBack={() => setIsPicking(false)}
      />
    );
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSave({ ...draft, name: draft.name.trim() });
      }}
      autoComplete="off"
      className="flex min-h-0 flex-1 flex-col"
    >
      <div className="flex items-center justify-between gap-3 px-5 pt-5 pb-4">
        <h2 className="truncate font-display text-lg font-bold text-white">
          {library.id ? 'Edit Library' : 'New Library'}
        </h2>
        <button type="button" onClick={onClose} aria-label="Close" className={CLOSE_BUTTON_CLASS}>
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-5 pb-5">
        <div className="flex flex-col gap-2.5">
          <input
            aria-label="Name"
            placeholder="Name"
            maxLength={60}
            value={draft.name}
            onChange={(e) => change({ name: e.target.value })}
            data-lpignore="true"
            data-1p-ignore="true"
            className={INPUT}
          />
          <SelectMenu
            isField
            isTall
            ariaLabel="What It Holds"
            value={content?.[0] ?? 'tv'}
            options={contents.map(([value, { label }]) => ({ value, label }))}
            onChange={(key) => {
              const next = contents.find(([value]) => value === key)?.[1];
              if (next) change({ type: next.type, use: next.use });
            }}
          />
        </div>

        <div className="flex flex-col gap-2.5">
          <div className="flex items-center justify-between gap-3">
            <h3 className="font-display text-sm font-bold text-white">Folders</h3>
            <button type="button" onClick={() => setIsPicking(true)} className={SMALL_BUTTON_CLASS}>
              <Plus className="h-3.5 w-3.5" />
              Add Folder
            </button>
          </div>
          {draft.folders.length > 0 && (
            <ul className={LIST}>
              {draft.folders.map((path) => (
                <li key={path} className="flex h-12 items-center gap-3 pr-1.5 pl-4">
                  <Folder className="h-4 w-4 shrink-0 text-zinc-400" />
                  <span className="min-w-0 flex-1 truncate text-xs text-zinc-200" title={path}>
                    {path}
                  </span>
                  <button
                    type="button"
                    onClick={() => change({ folders: draft.folders.filter((f) => f !== path) })}
                    aria-label={`Remove ${path}`}
                    title="Remove"
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-zinc-400 transition-colors hover:bg-red-500/15 hover:text-red-200"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </li>
              ))}
            </ul>
          )}
          {missingIn && (
            <p className="text-[11px] leading-snug text-zinc-400">
              {`To download into this folder, add it in ${missingIn} too.`}
            </p>
          )}
        </div>

        {!library.id && (
          <div className={LIST}>
            <SettingRow title="Add a Collection for It">
              <ToggleSwitch
                checked={draft.inSidebar}
                onChange={(inSidebar) => change({ inSidebar })}
                ariaLabel="Add a Collection for It"
              />
            </SettingRow>
          </div>
        )}
        {error && (
          <p role="alert" className="text-xs text-red-300">
            {error}
          </p>
        )}
      </div>

      <div
        className={`grid gap-2 border-t border-white/[0.08] p-4 ${library.id ? 'grid-cols-2' : 'grid-cols-1'}`}
      >
        {library.id && (
          <button
            type="button"
            disabled={saving}
            onClick={() => onRemove(library)}
            className="h-11 rounded-xl border border-white/10 bg-white/[0.04] px-4 text-sm font-medium text-zinc-300 transition-colors hover:border-red-400/35 hover:bg-red-500/15 hover:text-red-200 disabled:opacity-50"
          >
            Remove
          </button>
        )}
        <button
          type="submit"
          disabled={saving || !draft.name.trim() || draft.folders.length === 0}
          className="bg-accent text-accent-fg h-11 rounded-xl px-4 text-sm font-semibold transition-opacity disabled:opacity-50"
        >
          {library.id ? (saving ? 'Saving' : 'Save') : saving ? 'Creating' : 'Create'}
        </button>
      </div>
    </form>
  );
}
