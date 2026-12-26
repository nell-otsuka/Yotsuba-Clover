import { FormEvent, ReactNode, useCallback, useEffect, useState } from 'react';
import { Check, ChevronLeft, Loader2, Search } from 'lucide-react';
import { AniListMedia } from '../../api/anilistApi';
import { describeAniListProblem, useAniListSync } from '../../hooks/useAniListSync';
import { useTouchDevice } from '../../hooks/useMediaQuery';
import {
  aniListDetails,
  aniListEntryLabel,
  aniListPlanLabel,
  aniListTitle,
} from '../../utils/anilist';
import { MediaImage } from '../ui/MediaImage';
import { MetaLine } from '../ui/MetaLine';

interface AniListMatchProps {
  sync: ReturnType<typeof useAniListSync>;
  title: string;
  isMovie: boolean;
  /** Shown under the title, where nothing else says it. */
  season?: string;
  searching: boolean;
  onSearching: (searching: boolean) => void;
  /** Only in the player, where the current episode can be saved. */
  playing?: { autoSync: boolean; thresholdPct: number };
  /** Changes the entry. It says what the entry is, so that is not said twice. */
  editor?: ReactNode;
  /** Takes the title off the list, when it is on it. */
  onRemove?: () => void;
}

const BUTTON =
  'rounded-lg border border-white/10 px-2.5 py-1 text-[11px] roomy:justify-center roomy:px-2 roomy:py-2.5 roomy:text-sm text-zinc-200 transition-colors hover:bg-white/10 disabled:opacity-50';
const PRIMARY =
  'bg-accent text-accent-fg inline-flex items-center gap-1 rounded-lg border border-transparent px-2.5 py-1 text-[11px] roomy:justify-center roomy:px-2 roomy:py-2.5 roomy:text-sm font-semibold disabled:opacity-50';

function Cover({ media, size }: { media?: AniListMedia; size: 'sm' | 'md' }) {
  const box = size === 'md' ? 'h-14 w-10 roomy:h-24 roomy:w-17' : 'h-10 w-7 roomy:h-16 roomy:w-11';
  return (
    <MediaImage
      src={media?.cover}
      className={`${box} shrink-0 rounded-md border border-white/10`}
    />
  );
}

/** The AniList entry of a title, and choosing another one. */
export function AniListMatch({
  sync,
  title,
  isMovie,
  season,
  searching,
  onSearching,
  playing,
  editor,
  onRemove,
}: AniListMatchProps) {
  const touch = useTouchDevice();
  const { match, loading, error, disconnected, busy } = sync;
  const needsUser = match?.state === 'unsure' || match?.state === 'none';
  const planLabel =
    playing && match
      ? `${aniListPlanLabel(match, isMovie)}${match.plan && !sync.thresholdReached ? ` once ${playing.thresholdPct}% is watched` : ''}`
      : '';

  return searching ? (
    <AniListSearch
      // There is only little room next to the video, so there it starts empty
      initialQuery={touch || !playing ? title : ''}
      onSearch={sync.search}
      onPick={(id) => {
        onSearching(false);
        sync.choose(id);
      }}
      onBack={() => onSearching(false)}
    />
  ) : disconnected ? (
    <p className="text-zinc-300">{error || 'AniList disconnected. Reconnect in Settings.'}</p>
  ) : error ? (
    <div className="flex items-center justify-between gap-3">
      <span className="text-zinc-300">{error}</span>
      <button type="button" onClick={sync.reload} className={`${BUTTON} shrink-0`}>
        Try Again
      </button>
    </div>
  ) : match?.state === 'ignored' ? (
    <div className="flex items-center justify-between gap-2">
      <span className="text-zinc-300">Not synced for this title</span>
      <button type="button" onClick={sync.forget} className={BUTTON}>
        Sync Again
      </button>
    </div>
  ) : match ? (
    <>
      {match.media ? (
        <div className="flex gap-2.5">
          <Cover media={match.media} size="md" />
          <div className="min-w-0 flex-1">
            <div
              className="truncate font-medium text-white roomy:whitespace-normal roomy:text-base"
              title={aniListTitle(match.media)}
            >
              {aniListTitle(match.media)}
            </div>
            {season && <p className="text-[11px] text-zinc-300 roomy:text-sm">{season}</p>}
            <MetaLine tight className="text-[11px] text-zinc-500 roomy:text-sm">
              {aniListDetails(match.media)}
            </MetaLine>
            {!editor && (
              <div className="mt-0.5 text-[11px] text-zinc-300 roomy:text-sm">
                {aniListEntryLabel(match, isMovie)}
              </div>
            )}
          </div>
        </div>
      ) : (
        <p className="text-zinc-300">No AniList entry found for this title.</p>
      )}

      {editor}

      {(needsUser || planLabel) && (
        <p
          className={`mt-2 text-[11px] roomy:mt-4 roomy:text-sm ${needsUser ? 'text-amber-200' : 'text-zinc-400'}`}
        >
          {needsUser
            ? match.media
              ? 'Nothing is synced until you confirm this entry.'
              : 'Pick the entry to sync this title.'
            : planLabel}
        </p>
      )}

      <div className="mt-2 flex flex-wrap items-center gap-1.5 roomy:mt-4 roomy:grid roomy:auto-cols-fr roomy:grid-flow-col roomy:gap-2">
        {match.state === 'unsure' && match.media && (
          <button
            type="button"
            disabled={busy}
            onClick={() => sync.choose(match.media!.id)}
            className={PRIMARY}
          >
            <Check className="h-3 w-3" strokeWidth={2.5} /> Confirm
          </button>
        )}
        {playing && !playing.autoSync && sync.canSync && match.plan && (
          <button
            type="button"
            disabled={busy || !sync.thresholdReached || sync.synced}
            onClick={sync.syncNow}
            className={PRIMARY}
          >
            {busy ? (
              <Loader2 className="h-3 w-3 animate-spin" />
            ) : (
              <Check className="h-3 w-3" strokeWidth={2.5} />
            )}
            <span>
              Update<span className="roomy:hidden"> AniList</span>
            </span>
          </button>
        )}
        <button type="button" onClick={() => onSearching(true)} className={BUTTON}>
          {editor ? 'Rematch' : 'Change'}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => sync.choose(null)}
          className="rounded-lg border border-transparent roomy:border-white/10 px-2 py-1 text-[11px] roomy:justify-center roomy:px-2 roomy:py-2.5 roomy:text-sm text-zinc-500 transition-colors hover:bg-white/10 hover:text-zinc-200"
        >
          Don't Sync
        </button>
        {onRemove && (
          <button
            type="button"
            disabled={busy}
            onClick={onRemove}
            className="rounded-lg border border-transparent roomy:border-white/10 px-2 py-1 text-[11px] roomy:justify-center roomy:px-2 roomy:py-2.5 roomy:text-sm text-zinc-500 transition-colors hover:bg-white/10 hover:text-red-300"
          >
            Remove
          </button>
        )}
      </div>
    </>
  ) : loading ? (
    <div className="flex items-center gap-2 text-zinc-400">
      <Loader2 className="h-3.5 w-3.5 animate-spin" /> Checking AniList
    </div>
  ) : null;
}

interface AniListSearchProps {
  initialQuery: string;
  onSearch: (q: string) => Promise<AniListMedia[]>;
  onPick: (mediaId: number) => void;
  onBack: () => void;
}

function AniListSearch({ initialQuery, onSearch, onPick, onBack }: AniListSearchProps) {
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
      <div className="mt-2 max-h-56 space-y-0.5 overflow-y-auto roomy:max-h-none">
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
            <Cover media={media} size="sm" />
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
