import type { FormEvent } from 'react';
import { useCallback, useEffect, useState } from 'react';
import { ChevronLeft, Loader2, Search } from 'lucide-react';
import type { AniListMedia } from '../../api/anilistApi';
import { describeAniListProblem } from '../../hooks/useAniListSync';
import { aniListDetails, aniListTitle } from '../../utils/anilist';
import { MediaImage } from '../ui/MediaImage';
import { MetaLine } from '../ui/MetaLine';

export function AniListCover({ media, size }: { media?: AniListMedia; size: 'sm' | 'md' }) {
  const box = size === 'md' ? 'h-14 w-10 roomy:h-24 roomy:w-17' : 'h-10 w-7 roomy:h-16 roomy:w-11';
  return (
    <MediaImage
      src={media?.cover}
      className={`${box} shrink-0 rounded-md border border-white/10`}
    />
  );
}

interface AniListSearchProps {
  initialQuery: string;
  onSearch: (q: string) => Promise<AniListMedia[]>;
  onPick: (mediaId: number) => void;
  onBack: () => void;
}

export function AniListSearch({ initialQuery, onSearch, onPick, onBack }: AniListSearchProps) {
  const [q, setQ] = useState(initialQuery);
  const [results, setResults] = useState<AniListMedia[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [problem, setProblem] = useState('');

  const run = useCallback(
    async (query: string) => {
      if (!query.trim()) return;
      setLoading(true);
      setProblem('');
      try {
        setResults(await onSearch(query.trim()));
      } catch (err) {
        setProblem(describeAniListProblem(err));
      } finally {
        setLoading(false);
      }
    },
    [onSearch]
  );

  useEffect(() => void run(initialQuery), [run, initialQuery]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    void run(q);
  };

  return (
    <div>
      <form onSubmit={submit} className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={onBack}
          aria-label="Back"
          className="flex h-7 w-7 shrink-0 items-center roomy:h-11 roomy:w-11 justify-center rounded-lg text-zinc-400 transition-colors hover:bg-white/10 hover:text-white"
        >
          <ChevronLeft className="h-4 w-4" />
        </button>
        <div className="flex flex-1 items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.04] px-2">
          <Search className="h-3.5 w-3.5 shrink-0 text-zinc-500" />
          <input
            autoFocus={!initialQuery}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => e.stopPropagation()}
            placeholder="Search AniList"
            autoComplete="off"
            data-lpignore="true"
            data-1p-ignore="true"
            className="h-7 w-full bg-transparent text-xs roomy:h-11 roomy:text-base text-white outline-none placeholder:text-zinc-500"
          />
        </div>
      </form>
      {/* Always the same height, whatever is found */}
      <div className="mt-2 h-56 space-y-0.5 overflow-y-auto roomy:h-[min(24rem,45dvh)]">
        {loading && (
          <div className="flex items-center gap-2 py-2 text-zinc-400">
            <Loader2 className="h-3.5 w-3.5 animate-spin" /> Searching
          </div>
        )}
        {problem && <p className="py-2 text-zinc-300">{problem}</p>}
        {results?.length === 0 && <p className="py-2 text-zinc-500">No results.</p>}
        {results?.map((media) => (
          <button
            key={media.id}
            type="button"
            onClick={() => onPick(media.id)}
            className="flex w-full items-center gap-2.5 rounded-lg p-1.5 text-left transition-colors hover:bg-white/10"
          >
            <AniListCover media={media} size="sm" />
            <div className="min-w-0">
              <div className="truncate text-xs text-white roomy:text-sm">{aniListTitle(media)}</div>
              <MetaLine tight className="text-[11px] text-zinc-500 roomy:text-sm">
                {aniListDetails(media)}
              </MetaLine>
            </div>
          </button>
        ))}
      </div>
    </div>
  );
}
