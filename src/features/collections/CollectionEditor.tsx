import { ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Search, X } from 'lucide-react';
import { CollectionChoices, MediaLibrary, settingsApi } from '../../api/settingsApi';
import { ConfirmDialog, ConfirmRequest } from '../../components/modals/ConfirmDialog';
import { ModalShell } from '../../components/modals/ModalShell';
import { CLOSE_BUTTON_CLASS } from '../../components/ui/buttonClasses';
import { COLLECTION_ICONS, CollectionIcon } from '../../components/ui/CollectionIcon';
import { MediaImage } from '../../components/ui/MediaImage';
import { useFeatures } from '../../hooks/useFeatures';
import { usePresence } from '../../hooks/usePresence';
import { MediaItem, UserAccount } from '../../types';
import {
  Collection,
  CollectionKind,
  isInCollection,
  KIND_LABELS,
  setInCollection,
  withGenresOf,
} from '../../utils/collections';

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

const INPUT =
  'h-10 w-full min-w-0 rounded-xl border border-white/10 bg-black/45 px-3 text-xs text-white placeholder:text-zinc-600 outline-none focus:border-white/25';
const LIST =
  'flex flex-col divide-y divide-white/[0.06] rounded-xl border border-white/[0.07] bg-white/[0.02]';
/** More choices than this get a search field. */
const MANY_OPTIONS = 24;
const SHOWN_TITLES = 40;

const LANGUAGE_NAMES = new Intl.DisplayNames(['en'], { type: 'language' });
function nameLanguage(code: string): string {
  try {
    return LANGUAGE_NAMES.of(code) ?? code;
  } catch {
    return code;
  }
}

interface Option {
  value: string;
  label: string;
}

/** Everything the library has of something, plus what was chosen before. */
function listOptions(
  found: (string | undefined)[],
  chosen: string[],
  nameOf = (value: string) => value
): Option[] {
  const values = new Set([...found, ...chosen].filter((value): value is string => Boolean(value)));
  return [...values]
    .map((value) => ({ value, label: nameOf(value) }))
    .sort((a, b) => a.label.localeCompare(b.label));
}

export function CollectionEditor({ collection, onClose, ...rest }: CollectionEditorProps) {
  const lastRef = useRef(collection);
  if (collection) lastRef.current = collection;
  const { mounted, closing } = usePresence(Boolean(collection), 140);
  const shown = collection ?? lastRef.current;
  const isEditedRef = useRef(false);
  const [question, setQuestion] = useState<ConfirmRequest | null>(null);
  if (!shown || !mounted) return null;
  const askClose = () => {
    if (!isEditedRef.current) return onClose();
    setQuestion({
      title: 'Discard Changes?',
      message: 'What you changed in this collection is not saved yet.',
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
        ariaLabel={shown.id ? `Edit ${shown.name}` : 'New Collection'}
        backdropClassName="items-end justify-center sm:items-center sm:p-4"
        panelClassName="flex max-h-[92dvh] w-full max-w-xl flex-col rounded-t-2xl border border-white/15 bg-[#111117] shadow-2xl sm:max-h-[85dvh] sm:rounded-2xl"
      >
        <EditorBody
          key={shown.id}
          collection={shown}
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
      const { titles: added } = await settingsApi.getBoxSetTitles(id);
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

  const { genreSource } = draft;
  const options = useMemo(
    () => ({
      genres: listOptions(
        titles.flatMap((t) => withGenresOf(t, { genreSource }).genres),
        collection.genres
      ),
      languages: listOptions(
        titles.map((t) => t.language),
        collection.languages,
        nameLanguage
      ),
      studios: listOptions(
        titles.flatMap((t) => (t.studios?.length ? t.studios : [t.studio])),
        collection.studios
      ),
    }),
    [titles, collection, genreSource]
  );
  const kinds = (Object.keys(KIND_LABELS) as CollectionKind[])
    .filter((kind) => !kind.startsWith('anime') || categories.includes('anime'))
    .map((value) => ({ value, label: KIND_LABELS[value] }));
  const libraryOptions = libraries
    .filter((library) => library.use !== 'hidden' || draft.libraries.includes(library.id))
    .map(({ id, name }) => ({ value: id, label: name }));

  const row = (id: string, title: string, value: string, content: ReactNode) => (
    <RuleRow
      key={id}
      title={title}
      value={value}
      isOpen={openRow === id}
      onToggle={() => setOpenRow((open) => (open === id ? null : id))}
    >
      {content}
    </RuleRow>
  );
  const choice = (id: string, title: string, all: Option[], chosen: string[], key: string) =>
    row(
      id,
      title,
      all
        .filter(({ value }) => chosen.includes(value))
        .map(({ label }) => label)
        .join(', ') || 'Any',
      <Chips options={all} chosen={chosen} onChange={(next) => change({ [key]: next })} />
    );

  const { fromYear, toYear, shownTo } = draft;
  const years =
    fromYear && toYear
      ? `${fromYear} to ${toYear}`
      : fromYear
        ? `From ${fromYear}`
        : toYear
          ? `Until ${toYear}`
          : 'Any';
  const viewers = !shownTo
    ? 'Everyone'
    : accounts
        .filter((a) => shownTo.includes(a.id))
        .map((a) => a.displayName)
        .join(', ') || 'Nobody';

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
          {collection.id ? 'Edit Collection' : 'New Collection'}
        </h2>
        <button type="button" onClick={onClose} aria-label="Close" className={CLOSE_BUTTON_CLASS}>
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-5 pb-5">
        <div className="flex flex-col gap-3">
          <input
            aria-label="Name"
            placeholder="Name"
            maxLength={40}
            value={draft.name}
            onChange={(e) => change({ name: e.target.value })}
            data-lpignore="true"
            className={INPUT}
          />
          <div role="group" aria-label="Icon" className="grid grid-cols-8 gap-1.5 sm:grid-cols-12">
            {COLLECTION_ICONS.map((name) => {
              const active = draft.icon === name;
              return (
                <button
                  key={name}
                  type="button"
                  aria-label={name}
                  aria-pressed={active}
                  onClick={() => change({ icon: name })}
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
        </div>

        <div className="flex flex-col gap-2.5">
          <div>
            <h3 className="font-display text-sm font-bold text-white">Rules</h3>
            <p className="mt-0.5 text-xs text-zinc-400">Titles that fit every rule are in here.</p>
          </div>
          <div className={LIST}>
            {choice('kinds', 'Type', kinds, draft.kinds, 'kinds')}
            {choice('libraries', 'Libraries', libraryOptions, draft.libraries, 'libraries')}
            {choice('genres', 'Genres', options.genres, draft.genres, 'genres')}
            {categories.includes('anime') &&
              row(
                'genreSource',
                'Anime Genres From',
                draft.genreSource === 'tmdb' ? 'TMDB' : 'AniList',
                <SingleChips
                  options={[
                    { value: '', label: 'AniList' },
                    { value: 'tmdb', label: 'TMDB' },
                  ]}
                  chosen={draft.genreSource ?? ''}
                  onChange={(next) => {
                    const genreSource = next === 'tmdb' ? next : undefined;
                    const names = new Set(
                      titles.flatMap((t) => withGenresOf(t, { genreSource }).genres)
                    );
                    // The other source may not know them
                    const genres = draft.genres.filter((genre) => names.has(genre));
                    change({ genreSource, genres });
                  }}
                />
              )}
            {choice(
              'languages',
              'Original Language',
              options.languages,
              draft.languages,
              'languages'
            )}
            {choice('studios', 'Studios', options.studios, draft.studios, 'studios')}
            {row(
              'years',
              'Years',
              years,
              <div className="grid grid-cols-2 gap-2">
                <YearField
                  label="From"
                  value={fromYear}
                  onChange={(y) => change({ fromYear: y })}
                />
                <YearField label="Until" value={toYear} onChange={(y) => change({ toYear: y })} />
              </div>
            )}
          </div>
        </div>

        {boxSets.length > 0 && (
          <div className={LIST}>
            {row(
              'copy',
              'Copy From Jellyfin',
              '',
              <div className="flex flex-col gap-3">
                <Chips
                  options={boxSets.map(({ id, name }) => ({ value: id, label: name }))}
                  chosen={[]}
                  onChange={([id]) => void copyBoxSet(id)}
                />
                <p className={copyError ? 'text-xs text-red-300' : 'text-[11px] text-zinc-500'}>
                  {copyError || 'Adds the titles of a collection you made there.'}
                </p>
              </div>
            )}
          </div>
        )}

        <TitlePicker draft={draft} titles={titles} onChange={setDraft} />

        <div className={LIST}>
          {(sources?.movieFolders.length ?? 0) > 1 &&
            row(
              'movieFolder',
              'Save New Movies To',
              draft.movieFolder || 'Automatic',
              <SingleChips
                options={listFolders(sources!.movieFolders, draft.movieFolder)}
                chosen={draft.movieFolder}
                onChange={(movieFolder) => change({ movieFolder })}
              />
            )}
          {(sources?.seriesFolders.length ?? 0) > 1 &&
            row(
              'seriesFolder',
              'Save New Series To',
              draft.seriesFolder || 'Automatic',
              <SingleChips
                options={listFolders(sources!.seriesFolders, draft.seriesFolder)}
                chosen={draft.seriesFolder}
                onChange={(seriesFolder) => change({ seriesFolder })}
              />
            )}
          {row(
            'viewers',
            'Who Sees It',
            viewers,
            <div className="flex flex-col gap-3">
              <Chips
                options={[
                  { value: 'all', label: 'Everyone' },
                  { value: 'some', label: 'Only Some People' },
                ]}
                chosen={[shownTo ? 'some' : 'all']}
                onChange={(next) => {
                  // Two of them means the other one was pressed
                  if (next.length === 2) change({ shownTo: shownTo ? null : [] });
                }}
              />
              {shownTo && (
                <Chips
                  options={accounts.map((a) => ({ value: a.id, label: a.displayName }))}
                  chosen={shownTo}
                  onChange={(next) => change({ shownTo: next })}
                />
              )}
              <p className="text-[11px] leading-snug text-zinc-500">
                Hides the collection only. What someone may watch is set in Jellyfin.
              </p>
            </div>
          )}
        </div>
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

interface RuleRowProps {
  title: string;
  value: string;
  isOpen: boolean;
  onToggle: () => void;
  children: ReactNode;
}

function RuleRow({ title, value, isOpen, onToggle, children }: RuleRowProps) {
  return (
    <div>
      <button
        type="button"
        aria-expanded={isOpen}
        onClick={onToggle}
        className="flex h-12 w-full items-center gap-3 px-4 text-left text-xs transition-colors hover:bg-white/[0.03]"
      >
        <span className="shrink-0 text-zinc-200">{title}</span>
        <span className="min-w-0 flex-1 truncate text-right text-zinc-500">{value}</span>
        <ChevronDown
          className={`h-4 w-4 shrink-0 text-zinc-500 transition-transform ${isOpen ? 'rotate-180' : ''}`}
        />
      </button>
      {isOpen && <div className="px-4 pt-1 pb-4">{children}</div>}
    </div>
  );
}

interface ChipsProps {
  options: Option[];
  chosen: string[];
  onChange: (chosen: string[]) => void;
}

function Chips({ options, chosen, onChange }: ChipsProps) {
  const [query, setQuery] = useState('');
  const needle = query.trim().toLowerCase();
  const isLong = options.length > MANY_OPTIONS;
  const matches = options.filter(({ label }) => label.toLowerCase().includes(needle));
  // What is chosen stays in sight, however many there are
  const shown = isLong
    ? [
        ...matches.filter(({ value }) => chosen.includes(value)),
        ...matches.filter(({ value }) => !chosen.includes(value)).slice(0, MANY_OPTIONS),
      ]
    : matches;
  if (options.length === 0) {
    return <p className="text-xs text-zinc-500">Nothing to choose from yet.</p>;
  }
  return (
    <div className="flex flex-col gap-2.5">
      {isLong && (
        <input
          aria-label="Search"
          placeholder={`Search all ${options.length}`}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          data-lpignore="true"
          className={INPUT}
        />
      )}
      <div className="flex flex-wrap gap-1.5">
        {shown.map(({ value, label }) => {
          const active = chosen.includes(value);
          return (
            <button
              key={value}
              type="button"
              aria-pressed={active}
              onClick={() =>
                onChange(active ? chosen.filter((v) => v !== value) : [...chosen, value])
              }
              className={`h-8 max-w-full truncate rounded-lg px-3 text-xs font-medium transition-colors max-sm:h-9 ${
                active
                  ? 'bg-accent text-accent-fg'
                  : 'bg-white/[0.05] text-zinc-300 hover:bg-white/[0.1] hover:text-white'
              }`}
            >
              {label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

interface SingleChipsProps {
  options: Option[];
  chosen: string;
  onChange: (value: string) => void;
}

/** Only one of them at a time. */
function SingleChips({ options, chosen, onChange }: SingleChipsProps) {
  return (
    <Chips
      options={options}
      chosen={[chosen]}
      onChange={(next) => {
        const other = next.find((value) => value !== chosen);
        if (other !== undefined) onChange(other);
      }}
    />
  );
}

const listFolders = (folders: string[], chosen: string): Option[] => [
  { value: '', label: 'Automatic' },
  ...listOptions(folders, chosen ? [chosen] : []),
];

interface YearFieldProps {
  label: string;
  value: number | null;
  onChange: (year: number | null) => void;
}

/** A year only counts once all of it is typed. */
function YearField({ label, value, onChange }: YearFieldProps) {
  const [text, setText] = useState(value ? String(value) : '');
  return (
    <input
      aria-label={label}
      placeholder={label}
      inputMode="numeric"
      maxLength={4}
      value={text}
      onChange={(e) => {
        const next = e.target.value.replace(/\D/g, '');
        setText(next);
        const year = Number(next);
        onChange(year >= 1870 && year <= 2200 ? year : null);
      }}
      className={INPUT}
    />
  );
}

interface TitlePickerProps {
  draft: Collection;
  titles: MediaItem[];
  onChange: (draft: Collection) => void;
}

/** What is in the collection right now. Titles can be put in or taken out by hand. */
function TitlePicker({ draft, titles, onChange }: TitlePickerProps) {
  const [query, setQuery] = useState('');
  const needle = query.trim().toLowerCase();
  const inside = useMemo(
    () => new Set(titles.filter((t) => isInCollection(t, draft)).map((t) => t.id)),
    [titles, draft]
  );
  const matches = useMemo(
    () =>
      titles
        .filter((t) =>
          needle
            ? [t.title, t.originalTitle].some((name) => name?.toLowerCase().includes(needle))
            : inside.has(t.id)
        )
        .sort((a, b) => a.title.localeCompare(b.title)),
    [titles, inside, needle]
  );
  return (
    <div className="flex flex-col gap-2.5">
      <h3 className="flex items-baseline gap-2 font-display text-sm font-bold text-white">
        Titles
        <span className="text-xs font-medium tabular-nums text-zinc-500">{inside.size}</span>
      </h3>
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
        <input
          aria-label="Add or remove a title"
          placeholder="Add or remove a title"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.preventDefault();
          }}
          data-lpignore="true"
          className={`${INPUT} pl-9`}
        />
      </div>
      {matches.length > 0 ? (
        <ul className={`${LIST} max-h-64 overflow-y-auto`}>
          {matches.slice(0, SHOWN_TITLES).map((title) => {
            const isIn = inside.has(title.id);
            return (
              <li key={title.id}>
                <button
                  type="button"
                  aria-pressed={isIn}
                  onClick={() => onChange(setInCollection(title, draft, !isIn))}
                  className="flex h-14 w-full items-center gap-3 px-3 text-left transition-colors hover:bg-white/[0.03]"
                >
                  <MediaImage src={title.poster} className="h-10 w-7 shrink-0 rounded" />
                  <span className="min-w-0 flex-1 truncate text-xs text-zinc-200">
                    {title.title}
                    <span className="ml-2 text-zinc-500">{title.year}</span>
                  </span>
                  <span
                    className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md ${
                      isIn ? 'bg-accent text-accent-fg' : 'bg-white/[0.08]'
                    }`}
                  >
                    {isIn && <Check className="h-3.5 w-3.5" strokeWidth={3} />}
                  </span>
                </button>
              </li>
            );
          })}
          {matches.length > SHOWN_TITLES && (
            <li className="px-3 py-3 text-center text-[11px] text-zinc-500">
              {`${needle ? 'Keep typing' : 'Search'} to see ${matches.length - SHOWN_TITLES} more`}
            </li>
          )}
        </ul>
      ) : (
        <p className="text-xs text-zinc-500">
          {needle ? 'No title found' : 'Nothing yet. Choose a rule or add titles by hand.'}
        </p>
      )}
    </div>
  );
}
