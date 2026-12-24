import { FormEvent, useCallback, useEffect, useState } from 'react';
import { Check, ChevronLeft, ListChecks, Loader2, Search } from 'lucide-react';
import { AniListMedia } from '../../api/anilistApi';
import { MediaImage } from '../../components/ui/MediaImage';
import { useAniListSync } from '../../hooks/useAniListSync';
import { useTouchDevice } from '../../hooks/useTouchDevice';
import {
  aniListDetails,
  aniListEntryLabel,
  aniListPlanLabel,
  aniListTitle,
} from '../../utils/anilist';
import { PlayerSheet } from './PlayerSheet';

interface AniListPanelProps {
  sync: ReturnType<typeof useAniListSync>;
  title: string;
  isMovie: boolean;
  autoSync: boolean;
  thresholdPct: number;
  /** Follows the player controls, so the tab hides when the mouse is idle. */
  controlsVisible: boolean;
}

const BUTTON =
  'rounded-lg border border-white/10 px-2.5 py-1 text-[11px] pointer-coarse:justify-center pointer-coarse:px-2 pointer-coarse:py-2.5 pointer-coarse:text-sm text-zinc-200 transition-colors hover:bg-white/10 disabled:opacity-50';
const PRIMARY =
  'bg-accent text-accent-fg inline-flex items-center gap-1 rounded-lg border border-transparent px-2.5 py-1 text-[11px] pointer-coarse:justify-center pointer-coarse:px-2 pointer-coarse:py-2.5 pointer-coarse:text-sm font-semibold disabled:opacity-50';

function Cover({ media, size }: { media?: AniListMedia; size: 'sm' | 'md' }) {
  const box =
    size === 'md'
      ? 'h-14 w-10 pointer-coarse:h-24 pointer-coarse:w-17'
      : 'h-10 w-7 pointer-coarse:h-16 pointer-coarse:w-11';
  return (
    <MediaImage
      src={media?.cover}
      className={`${box} shrink-0 rounded-md border border-white/10`}
    />
  );
}

/** A thin tab at the top edge of the player that grows into the AniList panel on hover.
 *  On phones and tablets a button that opens a sheet. */
export function AniListPanel({
  sync,
  title,
  isMovie,
  autoSync,
  thresholdPct,
  controlsVisible,
}: AniListPanelProps) {
  const touch = useTouchDevice();
  const { match, loading, error, disconnected, busy } = sync;
  const [expanded, setExpanded] = useState(false);
  const [searching, setSearching] = useState(false);
  const open = expanded || searching;
  const needsUser = match?.state === 'unsure' || match?.state === 'none';

  if (!match && !loading && !error && !disconnected) return null;

  const stop = (e: { stopPropagation: () => void }) => e.stopPropagation();

  const body = searching ? (
    <AniListSearch
      // Typing is slow on a phone, so results for this title are there right away
      initialQuery={touch ? title : ''}
      onSearch={sync.search}
      onPick={(id) => {
        setSearching(false);
        sync.choose(id);
      }}
      onBack={() => setSearching(false)}
    />
  ) : error || disconnected ? (
    <p className="text-zinc-300">
      {disconnected || (error && /expired|revoked|not connected/i.test(error))
        ? error || 'AniList disconnected. Reconnect in Settings.'
        : 'AniList did not answer. Nothing is synced for now.'}
    </p>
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
              className="truncate font-medium text-white pointer-coarse:whitespace-normal pointer-coarse:text-base"
              title={aniListTitle(match.media)}
            >
              {aniListTitle(match.media)}
            </div>
            <div className="text-[11px] text-zinc-500 pointer-coarse:text-sm">
              {aniListDetails(match.media)}
            </div>
            <div className="mt-0.5 text-[11px] text-zinc-300 pointer-coarse:text-sm">
              {aniListEntryLabel(match)}
            </div>
          </div>
        </div>
      ) : (
        <p className="text-zinc-300">No AniList entry found for this title.</p>
      )}

      <p
        className={`mt-2 text-[11px] pointer-coarse:mt-4 pointer-coarse:text-sm ${needsUser ? 'text-amber-200' : 'text-zinc-400'}`}
      >
        {needsUser
          ? match.media
            ? 'Nothing is synced until you confirm this entry.'
            : 'Pick the entry to sync this title.'
          : `${aniListPlanLabel(match, isMovie)}${match.plan && autoSync ? ` at ${thresholdPct}%` : ''}`}
      </p>

      <div className="mt-2 flex flex-wrap items-center gap-1.5 pointer-coarse:mt-4 pointer-coarse:grid pointer-coarse:auto-cols-fr pointer-coarse:grid-flow-col pointer-coarse:gap-2">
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
        {!autoSync && sync.canSync && match.plan && (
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
              Update<span className="pointer-coarse:hidden"> AniList</span>
            </span>
          </button>
        )}
        <button type="button" onClick={() => setSearching(true)} className={BUTTON}>
          Change
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => sync.choose(null)}
          className="rounded-lg border border-transparent pointer-coarse:border-white/10 px-2 py-1 text-[11px] pointer-coarse:justify-center pointer-coarse:px-2 pointer-coarse:py-2.5 pointer-coarse:text-sm text-zinc-500 transition-colors hover:bg-white/10 hover:text-zinc-200"
        >
          Don't Sync
        </button>
      </div>
    </>
  ) : loading ? (
    <div className="flex items-center gap-2 text-zinc-400">
      <Loader2 className="h-3.5 w-3.5 animate-spin" /> Checking AniList
    </div>
  ) : null;

  if (touch) {
    return (
      <>
        <button
          type="button"
          onClick={() => setExpanded(true)}
          aria-label="AniList"
          className="relative flex h-11 w-11 items-center justify-center text-zinc-200"
        >
          <ListChecks className="h-6 w-6" />
          {needsUser && (
            <span className="absolute right-2 top-2 h-2 w-2 rounded-full bg-amber-300 ring-2 ring-black/80" />
          )}
        </button>
        <PlayerSheet
          open={open}
          title="AniList"
          tall={searching}
          onClose={() => {
            setExpanded(false);
            setSearching(false);
          }}
        >
          <div className="px-3 py-2 text-sm">{body}</div>
        </PlayerSheet>
      </>
    );
  }

  return (
    <div
      onClick={stop}
      onDoubleClick={stop}
      onMouseEnter={() => setExpanded(true)}
      onMouseLeave={() => setExpanded(false)}
      className={`absolute left-1/2 top-0 z-30 max-w-[calc(100%-2rem)] -translate-x-1/2 transition-opacity duration-200 ${
        controlsVisible || open ? 'opacity-100' : 'pointer-events-none opacity-0'
      }`}
    >
      <div
        className={`overflow-hidden rounded-b-xl border border-t-0 border-white/15 bg-[#111117]/95 shadow-2xl backdrop-blur-md transition-[width] duration-200 ${
          open ? 'w-72 max-w-full' : 'w-20'
        }`}
      >
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          aria-label="AniList"
          aria-expanded={open}
          className="flex h-6 w-full items-center justify-center sm:h-3"
        >
          <span
            className={`h-0.5 w-8 rounded-full ${needsUser ? 'bg-amber-300' : 'bg-white/40'}`}
          />
        </button>
        <div
          className={`grid transition-[grid-template-rows] duration-200 ${
            open ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'
          }`}
        >
          <div className="min-h-0 overflow-hidden">
            <div className="w-72 max-w-full px-2.5 pb-2.5 text-xs">{body}</div>
          </div>
        </div>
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
  const [failed, setFailed] = useState(false);

  const run = useCallback(
    async (query: string) => {
      if (!query.trim()) return;
      setLoading(true);
      setFailed(false);
      try {
        setResults(await onSearch(query.trim()));
      } catch {
        setFailed(true);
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
          className="flex h-7 w-7 shrink-0 items-center pointer-coarse:h-11 pointer-coarse:w-11 justify-center rounded-lg text-zinc-400 transition-colors hover:bg-white/10 hover:text-white"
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
            className="h-7 w-full bg-transparent text-xs pointer-coarse:h-11 pointer-coarse:text-base text-white outline-none placeholder:text-zinc-500"
          />
        </div>
      </form>
      <div className="mt-2 max-h-56 space-y-0.5 overflow-y-auto pointer-coarse:max-h-none">
        {loading && (
          <div className="flex items-center gap-2 py-2 text-zinc-400">
            <Loader2 className="h-3.5 w-3.5 animate-spin" /> Searching
          </div>
        )}
        {failed && <p className="py-2 text-zinc-300">AniList did not answer. Try again.</p>}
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
              <div className="truncate text-xs text-white pointer-coarse:text-sm">
                {aniListTitle(media)}
              </div>
              <div className="text-[11px] text-zinc-500 pointer-coarse:text-sm">
                {aniListDetails(media)}
              </div>
            </div>
          </button>
        ))}
      </div>
    </div>
  );
}
