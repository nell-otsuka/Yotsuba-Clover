import { useMemo, useState } from 'react';
import { Check, Search } from 'lucide-react';
import { MediaImage } from '../../components/ui/MediaImage';
import type { MediaItem } from '../../types';
import type { Collection } from '../../utils/collections';
import { isInCollection, setInCollection } from '../../utils/collections';
import { INPUT_CLASS, LIST_CLASS } from './CollectionRuleInputs';

const SHOWN_TITLES = 40;

interface TitlePickerProps {
  draft: Collection;
  titles: MediaItem[];
  onChange: (draft: Collection) => void;
}

/** What is in the collection right now. Titles can be put in or taken out by hand. */
export function TitlePicker({ draft, titles, onChange }: TitlePickerProps) {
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
          data-1p-ignore="true"
          className={`${INPUT_CLASS} pl-9`}
        />
      </div>
      {matches.length > 0 ? (
        <ul className={`${LIST_CLASS} max-h-64 overflow-y-auto`}>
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
