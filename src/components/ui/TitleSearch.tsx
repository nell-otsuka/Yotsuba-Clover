import type { FormEvent, ReactNode } from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, Loader2, Search, X } from 'lucide-react';
import { MediaImage } from './MediaImage';
import { MetaLine } from './MetaLine';

export function TitleCover({ src, size }: { src?: string | null; size: 'sm' | 'md' }) {
  const box = size === 'md' ? 'h-14 w-10 roomy:h-24 roomy:w-17' : 'h-10 w-7 roomy:h-16 roomy:w-11';
  return (
    <MediaImage src={src} className={`${box} shrink-0 rounded-md border border-white/10`} />
  );
}

export interface FoundTitle {
  id: string;
  title: string;
  details: ReactNode;
  cover?: string | null;
}

interface TitleSearchProps {
  /** Like `Search AniList`. */
  label: string;
  initialQuery: string;
  onSearch: (q: string) => Promise<FoundTitle[]>;
  describeProblem: (err: unknown) => string;
  onPick: (id: string) => void;
  /** Missing where there is nothing to go back to. */
  onBack?: () => void;
}

/** Finds one title on another site, to pick it. */
export function TitleSearch({
  label,
  initialQuery,
  onSearch,
  describeProblem,
  onPick,
  onBack,
}: TitleSearchProps) {
  const [q, setQ] = useState(initialQuery);
  const [results, setResults] = useState<FoundTitle[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [problem, setProblem] = useState('');
  const reqIdRef = useRef(0);

  const run = useCallback(
    async (query: string) => {
      const trimmed = query.trim();
      if (!trimmed) return;
      const id = ++reqIdRef.current;
      setLoading(true);
      setProblem('');
      setResults(null);
      try {
        const next = await onSearch(trimmed);
        if (reqIdRef.current === id) setResults(next);
      } catch (err) {
        if (reqIdRef.current === id) {
          setResults(null);
          setProblem(describeProblem(err));
        }
      } finally {
        if (reqIdRef.current === id) setLoading(false);
      }
    },
    [onSearch, describeProblem]
  );

  useEffect(() => {
    void run(initialQuery);
    return () => {
      reqIdRef.current += 1;
    };
  }, [run, initialQuery]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    void run(q);
  };

  return (
    <div>
      <form onSubmit={submit} className="flex items-center gap-1.5">
        {onBack && (
          <button
            type="button"
            onClick={onBack}
            aria-label="Back"
            className="flex h-7 w-7 shrink-0 items-center roomy:h-11 roomy:w-11 justify-center rounded-lg text-zinc-400 transition-colors hover:bg-white/10 hover:text-white"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
        )}
        <div className="flex flex-1 items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.04] pl-2 pr-0.5 has-[:focus-visible]:border-white/30 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-white/25">
          <Search className="h-3.5 w-3.5 shrink-0 text-zinc-500" />
          <input
            aria-label={label}
            autoFocus={!initialQuery}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => e.stopPropagation()}
            placeholder={label}
            autoComplete="off"
            data-lpignore="true"
            data-1p-ignore="true"
            className="h-7 w-full bg-transparent text-xs roomy:h-11 roomy:text-base text-white outline-none placeholder:text-zinc-500"
          />
          {q && (
            <button
              type="button"
              onClick={() => setQ('')}
              aria-label="Clear search"
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-zinc-400 transition-colors hover:text-white roomy:h-9 roomy:w-9"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </form>
      {/* Always the same height, whatever is found */}
      <div className="mt-2 h-56 space-y-0.5 overflow-y-auto roomy:h-[min(24rem,45dvh)]">
        {loading && (
          <div className="flex items-center gap-2 py-2 text-zinc-400">
            <Loader2 className="h-3.5 w-3.5 animate-spin" /> Searching
          </div>
        )}
        {problem && (
          <p role="alert" className="py-2 text-zinc-300">
            {problem}
          </p>
        )}
        {results?.length === 0 && <p className="py-2 text-zinc-500">No results.</p>}
        {results?.map((found) => (
          <button
            key={found.id}
            type="button"
            onClick={() => onPick(found.id)}
            className="flex w-full items-center gap-2.5 rounded-lg p-1.5 text-left transition-colors hover:bg-white/10"
          >
            <TitleCover src={found.cover} size="sm" />
            <div className="min-w-0">
              <div className="truncate text-xs text-white roomy:text-sm">{found.title}</div>
              <MetaLine tight className="text-[11px] text-zinc-500 roomy:text-sm">
                {found.details}
              </MetaLine>
            </div>
          </button>
        ))}
      </div>
    </div>
  );
}
