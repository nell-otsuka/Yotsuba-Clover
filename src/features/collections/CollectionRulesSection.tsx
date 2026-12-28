import { useMemo } from 'react';
import type { ReactNode } from 'react';
import type { CollectionChoices, MediaLibrary } from '../../api/settingsApi';
import type { CategoryTab, MediaItem, UserAccount } from '../../types';
import type { Collection, CollectionKind } from '../../utils/collections';
import { KIND_LABELS, withGenresOf } from '../../utils/collections';
import { nameLanguage } from '../../utils/subtitles';
import {
  Chips,
  LIST_CLASS,
  RuleRow,
  SingleChips,
  YearField,
} from './CollectionRuleInputs';
import { listFolders, listOptions } from './collectionRuleOptions';
import type { Option } from './collectionRuleOptions';

function formatYearRange(fromYear: number | null, toYear: number | null): string {
  if (fromYear && toYear) return `${fromYear} to ${toYear}`;
  if (fromYear) return `From ${fromYear}`;
  if (toYear) return `Until ${toYear}`;
  return 'Any';
}

function formatSelectedLabels(all: Option[], chosen: string[]): string {
  return (
    all
      .filter(({ value }) => chosen.includes(value))
      .map(({ label }) => label)
      .join(', ') || 'Any'
  );
}

function formatViewersLabel(shownTo: string[] | null, accounts: UserAccount[]): string {
  if (!shownTo) return 'Everyone';
  return (
    accounts
      .filter((a) => shownTo.includes(a.id))
      .map((a) => a.displayName)
      .join(', ') || 'Nobody'
  );
}

interface CollectionRulesSectionProps {
  draft: Collection;
  collection: Collection;
  titles: MediaItem[];
  libraries: MediaLibrary[];
  categories: CategoryTab[];
  openRow: string | null;
  onToggleRow: (id: string) => void;
  onChange: (patch: Partial<Collection>) => void;
}

export function CollectionRulesSection({
  draft,
  collection,
  titles,
  libraries,
  categories,
  openRow,
  onToggleRow,
  onChange,
}: CollectionRulesSectionProps) {
  const { genreSource, fromYear, toYear } = draft;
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
      onToggle={() => onToggleRow(id)}
    >
      {content}
    </RuleRow>
  );
  const choice = (id: string, title: string, all: Option[], chosen: string[], key: string) =>
    row(
      id,
      title,
      formatSelectedLabels(all, chosen),
      <Chips options={all} chosen={chosen} onChange={(next) => onChange({ [key]: next })} />
    );

  const handleGenreSourceChange = (next: string) => {
    const nextSource = next === 'tmdb' ? next : undefined;
    const names = new Set(titles.flatMap((t) => withGenresOf(t, { genreSource: nextSource }).genres));
    // The other source may not know them
    const genres = draft.genres.filter((genre) => names.has(genre));
    onChange({ genreSource: nextSource, genres });
  };

  return (
    <div className="flex flex-col gap-2.5">
      <div>
        <h3 className="font-display text-sm font-bold text-white">Rules</h3>
        <p className="mt-0.5 text-xs text-zinc-400">Titles that fit every rule are in here.</p>
      </div>
      <div className={LIST_CLASS}>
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
              onChange={handleGenreSourceChange}
            />
          )}
        {choice('languages', 'Original Language', options.languages, draft.languages, 'languages')}
        {choice('studios', 'Studios', options.studios, draft.studios, 'studios')}
        {row(
          'years',
          'Years',
          formatYearRange(fromYear, toYear),
          <div className="grid grid-cols-2 gap-2">
            <YearField label="From" value={fromYear} onChange={(y) => onChange({ fromYear: y })} />
            <YearField label="Until" value={toYear} onChange={(y) => onChange({ toYear: y })} />
          </div>
        )}
      </div>
    </div>
  );
}

interface CollectionAccessSectionProps {
  draft: Collection;
  sources: CollectionChoices | null;
  accounts: UserAccount[];
  openRow: string | null;
  onToggleRow: (id: string) => void;
  onChange: (patch: Partial<Collection>) => void;
}

export function CollectionAccessSection({
  draft,
  sources,
  accounts,
  openRow,
  onToggleRow,
  onChange,
}: CollectionAccessSectionProps) {
  const { shownTo } = draft;
  const movieFolders = sources?.movieFolders ?? [];
  const seriesFolders = sources?.seriesFolders ?? [];

  const row = (id: string, title: string, value: string, content: ReactNode) => (
    <RuleRow
      key={id}
      title={title}
      value={value}
      isOpen={openRow === id}
      onToggle={() => onToggleRow(id)}
    >
      {content}
    </RuleRow>
  );

  return (
    <div className={LIST_CLASS}>
      {movieFolders.length > 1 &&
        row(
          'movieFolder',
          'Save New Movies To',
          draft.movieFolder || 'Automatic',
          <SingleChips
            options={listFolders(movieFolders, draft.movieFolder)}
            chosen={draft.movieFolder}
            onChange={(movieFolder) => onChange({ movieFolder })}
          />
        )}
      {seriesFolders.length > 1 &&
        row(
          'seriesFolder',
          'Save New Series To',
          draft.seriesFolder || 'Automatic',
          <SingleChips
            options={listFolders(seriesFolders, draft.seriesFolder)}
            chosen={draft.seriesFolder}
            onChange={(seriesFolder) => onChange({ seriesFolder })}
          />
        )}
      {row(
        'viewers',
        'Who Sees It',
        formatViewersLabel(shownTo, accounts),
        <div className="flex flex-col gap-3">
          <Chips
            options={[
              { value: 'all', label: 'Everyone' },
              { value: 'some', label: 'Only Some People' },
            ]}
            chosen={[shownTo ? 'some' : 'all']}
            onChange={(next) => {
              // Two of them means the other one was pressed
              if (next.length === 2) onChange({ shownTo: shownTo ? null : [] });
            }}
          />
          {shownTo && (
            <Chips
              options={accounts.map((a) => ({ value: a.id, label: a.displayName }))}
              chosen={shownTo}
              onChange={(next) => onChange({ shownTo: next })}
            />
          )}
          <p className="text-[11px] leading-snug text-zinc-500">
            Hides the collection only. What someone may watch is set in Jellyfin.
          </p>
        </div>
      )}
    </div>
  );
}
