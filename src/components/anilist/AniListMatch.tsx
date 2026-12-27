import { FormEvent, ReactNode, useCallback, useEffect, useState } from 'react';
import { Check, ChevronLeft, Loader2, Search } from 'lucide-react';
import type { AniListMatchResponse, AniListMedia } from '../../api/anilistApi';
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
  /** How many rows the editor will have, which keep their place while the entry loads. */
  editorRows?: number;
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

/** What happens with the current episode, and when. */
function describePlan(
  match: AniListMatchResponse,
  isMovie: boolean,
  { thresholdReached }: AniListMatchProps['sync'],
  { autoSync, thresholdPct }: NonNullable<AniListMatchProps['playing']>
): string {
  const plan = aniListPlanLabel(match, isMovie);
  if (!match.plan || thresholdReached) return plan;
  const when = `once ${thresholdPct}% is watched`;
  return autoSync ? `${plan} ${when}` : `Update is possible ${when}`;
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
  editorRows = 0,
  onRemove,
}: AniListMatchProps) {
  const touch = useTouchDevice();
  const { match, error, disconnected, busy } = sync;
  const isUnsure = match?.state === 'unsure' && Boolean(match.media);
  const planLabel = playing && match?.media ? describePlan(match, isMovie, sync, playing) : '';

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

      {(isUnsure || planLabel) && (
        <p
          className={`mt-2 text-[11px] roomy:mt-4 roomy:text-sm ${isUnsure ? 'text-amber-200' : 'text-zinc-400'}`}
        >
          {isUnsure ? 'Nothing is synced until you confirm this entry.' : planLabel}
        </p>
      )}

      <div
        className={`mt-2 flex flex-wrap items-center gap-1.5 whitespace-nowrap roomy:mt-4 roomy:grid roomy:grid-flow-col roomy:[&>button]:px-1! ${
          // Three of them only fit on one line of a dialog when each is as wide as its words
          onRemove ? 'roomy:[&>button]:text-xs!' : isUnsure ? '' : 'roomy:auto-cols-fr roomy:gap-2'
        }`}
      >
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
          {match.media ? 'Change Entry' : 'Find Entry'}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => sync.choose(null)}
          className={BUTTON}
        >
          Don't Sync
        </button>
        {onRemove && (
          <button
            type="button"
            disabled={busy}
            onClick={onRemove}
            className={`${BUTTON} hover:text-red-300`}
          >
            Remove from List
          </button>
        )}
      </div>
    </>
  ) : (
    <EntrySkeleton rows={editorRows} hasNote={Boolean(playing)} />
  );
}

const BAR = 'rounded bg-white/[0.06]';

/** An entry in its final size, while AniList is asked. */
function EntrySkeleton({ rows, hasNote }: { rows: number; hasNote: boolean }) {
  return (
    <div role="status" aria-label="Loading" className="animate-pulse">
      <div className="flex gap-2.5">
        <div className={`h-14 w-10 shrink-0 roomy:h-24 roomy:w-17 ${BAR}`} />
        <div className="flex-1 space-y-2">
          <div className={`h-3 w-3/4 roomy:h-4 ${BAR}`} />
          <div className={`h-3 w-1/2 ${BAR}`} />
        </div>
      </div>
      {rows > 0 && (
        <div className="mt-4 flex flex-col gap-3">
          {Array.from({ length: rows }, (_, i) => (
            <div key={i} className="flex h-8 items-center justify-between pointer-coarse:h-10">
              <div className={`h-3 w-20 ${BAR}`} />
              <div className="h-full w-44 rounded-xl bg-white/[0.06]" />
            </div>
          ))}
        </div>
      )}
      {hasNote && <div className={`mt-2 h-4 w-2/3 roomy:mt-4 roomy:h-5 ${BAR}`} />}
      <div className="mt-2 flex gap-1.5 roomy:mt-4 roomy:gap-2">
        {[0, 1].map((i) => (
          <div key={i} className={`h-[26px] w-20 roomy:h-[42px] roomy:flex-1 ${BAR}`} />
        ))}
      </div>
    </div>
  );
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
