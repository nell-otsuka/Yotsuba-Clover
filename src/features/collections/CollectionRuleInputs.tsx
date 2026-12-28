import { useState } from 'react';
import type { ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';
import { ChipList } from '../../components/ui/ChipList';

export const INPUT_CLASS =
  'h-10 w-full min-w-0 rounded-xl border border-white/10 bg-black/45 px-3 text-xs text-white placeholder:text-zinc-600 outline-none focus:border-white/25';
export const LIST_CLASS =
  'flex flex-col divide-y divide-white/[0.06] rounded-xl border border-white/[0.07] bg-white/[0.02]';

/** More choices than this get a search field. */
const MANY_OPTIONS = 24;

const LANGUAGE_NAMES = new Intl.DisplayNames(['en'], { type: 'language' });

export function nameLanguage(code: string): string {
  try {
    return LANGUAGE_NAMES.of(code) ?? code;
  } catch {
    return code;
  }
}

export interface Option {
  value: string;
  label: string;
}

/** Everything the library has of something, plus what was chosen before. */
export function listOptions(
  found: (string | undefined)[],
  chosen: string[],
  nameOf = (value: string) => value
): Option[] {
  const values = new Set([...found, ...chosen].filter((value): value is string => Boolean(value)));
  return [...values]
    .map((value) => ({ value, label: nameOf(value) }))
    .sort((a, b) => a.label.localeCompare(b.label));
}

export const listFolders = (folders: string[], chosen: string): Option[] => [
  { value: '', label: 'Automatic' },
  ...listOptions(folders, chosen ? [chosen] : []),
];

interface RuleRowProps {
  title: string;
  value: string;
  isOpen: boolean;
  onToggle: () => void;
  children: ReactNode;
}

export function RuleRow({ title, value, isOpen, onToggle, children }: RuleRowProps) {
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

export function Chips({ options, chosen, onChange }: ChipsProps) {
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
          className={INPUT_CLASS}
        />
      )}
      <ChipList
        options={shown}
        chosen={chosen}
        onPress={(value) =>
          onChange(
            chosen.includes(value) ? chosen.filter((v) => v !== value) : [...chosen, value]
          )
        }
      />
    </div>
  );
}

interface SingleChipsProps {
  options: Option[];
  chosen: string;
  onChange: (value: string) => void;
}

/** Only one of them at a time. */
export function SingleChips({ options, chosen, onChange }: SingleChipsProps) {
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

interface YearFieldProps {
  label: string;
  value: number | null;
  onChange: (year: number | null) => void;
}

/** A year only counts once all of it is typed. */
export function YearField({ label, value, onChange }: YearFieldProps) {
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
      className={INPUT_CLASS}
    />
  );
}
