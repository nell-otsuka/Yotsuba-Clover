import { Search, X } from 'lucide-react';

interface DiscoverSearchFieldProps {
  value: string;
  onChange: (value: string) => void;
  onClear: () => void;
  /** Enter does not wait. */
  onSearch: () => void;
}

export function DiscoverSearchField({
  value,
  onChange,
  onClear,
  onSearch,
}: DiscoverSearchFieldProps) {
  return (
    <div className="relative min-w-0 flex-1 sm:max-w-64">
      <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
      <input
        type="text"
        aria-label="Search discover"
        autoComplete="off"
        data-lpignore="true"
        data-1p-ignore="true"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          // While Japanese is typed, Enter only takes over the word
          if (e.key === 'Enter' && !e.nativeEvent.isComposing) onSearch();
        }}
        placeholder="Search..."
        className={`h-8 w-full rounded-xl border border-white/10 bg-surface-field pointer-coarse:h-10 pl-9 text-xs text-zinc-100 placeholder:text-zinc-500 outline-none focus:border-white/25 ${value ? 'pr-8 pointer-coarse:pr-10' : 'pr-2'}`}
      />
      {value && (
        <button
          type="button"
          onClick={onClear}
          aria-label="Clear search"
          className="absolute right-0.5 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-md text-zinc-400 transition-colors hover:text-white pointer-coarse:h-9 pointer-coarse:w-9"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  );
}
