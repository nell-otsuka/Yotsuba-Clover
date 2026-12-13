import { FormEvent, useEffect, useState } from 'react';
import { AlertTriangle, Check, ChevronLeft, Loader2, Search, X } from 'lucide-react';
import { AniListMedia } from '../../api/anilistApi';
import { useAniListSync } from '../../hooks/useAniListSync';
import {
  aniListDetails,
  aniListEntryLabel,
  aniListPlanLabel,
  aniListTitle,
} from '../../utils/anilist';

const OPEN_MS = 6000;

interface AniListPanelProps {
  sync: ReturnType<typeof useAniListSync>;
  /** Changes when another title or season plays, to show the panel again. */
  titleKey: string;
  isMovie: boolean;
  autoSync: boolean;
  thresholdPct: number;
}

function Cover({ media }: { media?: AniListMedia }) {
  return media?.cover ? (
    <img src={media.cover} alt="" className="h-14 w-10 shrink-0 rounded-md object-cover" />
  ) : (
    <div className="h-14 w-10 shrink-0 rounded-md bg-white/[0.06]" />
  );
}

/** Shows what AniList entry is matched to what is playing, what will be saved, and lets the user fix it. */
export function AniListPanel({
  sync,
  titleKey,
  isMovie,
  autoSync,
  thresholdPct,
}: AniListPanelProps) {
  const { match, loading, error, busy } = sync;
  const needsUser = match?.state === 'unsure' || match?.state === 'none';
  const [open, setOpen] = useState(true);
  const [pinned, setPinned] = useState(false);
  const [searching, setSearching] = useState(false);

  // Open for a moment whenever another title starts, then fold into a chip
  useEffect(() => {
    setOpen(true);
    setPinned(false);
    setSearching(false);
    const timer = window.setTimeout(() => setOpen(false), OPEN_MS);
    return () => window.clearTimeout(timer);
  }, [titleKey]);

  const expanded = open || pinned || needsUser || searching;
  const stop = (e: { stopPropagation: () => void }) => e.stopPropagation();

  if (!match && !loading && !error) return null;

  if (!expanded) {
    return (
      <button
        type="button"
        onClick={(e) => {
          stop(e);
          setPinned(true);
        }}
        onDoubleClick={stop}
        className="absolute left-4 top-4 z-20 flex items-center gap-2 rounded-full border border-white/15 bg-[#111117]/85 px-3 py-1.5 text-[11px] font-medium text-zinc-200 backdrop-blur-md transition-colors hover:bg-[#111117]"
      >
        <span className="font-semibold text-[#3db4f2]">AniList</span>
        <span className="text-zinc-400">
          {match?.state === 'ignored'
            ? 'Not synced'
            : match?.media
              ? aniListEntryLabel(match)
              : 'Not matched'}
        </span>
      </button>
    );
  }

  return (
    <div
      onClick={stop}
      onDoubleClick={stop}
      className="popover-down-enter absolute left-4 top-4 z-20 w-80 max-w-[calc(100%-2rem)] rounded-2xl border border-white/15 bg-[#111117]/95 p-3 text-xs shadow-[0_14px_34px_-10px_rgba(0,0,0,0.9)] backdrop-blur-md"
    >
      <div className="mb-2 flex items-center justify-between">
        <span className="text-[11px] font-semibold text-[#3db4f2]">AniList</span>
        <button
          type="button"
          onClick={() => {
            setOpen(false);
            setPinned(false);
            setSearching(false);
          }}
          aria-label="Close AniList"
          className="flex h-6 w-6 items-center justify-center rounded-full text-zinc-500 transition-colors hover:bg-white/10 hover:text-zinc-200"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      {searching ? (
        <AniListSearch
          onSearch={sync.search}
          onPick={(id) => {
            setSearching(false);
            sync.choose(id);
          }}
          onBack={() => setSearching(false)}
        />
      ) : loading && !match ? (
        <div className="flex items-center gap-2 py-3 text-zinc-400">
          <Loader2 className="h-3.5 w-3.5 animate-spin" /> Checking AniList
        </div>
      ) : error ? (
        <p className="py-2 text-amber-200">{error}. Nothing will be synced.</p>
      ) : match?.state === 'ignored' ? (
        <div className="flex items-center justify-between gap-2">
          <span className="text-zinc-300">Not synced for this title</span>
          <button
            type="button"
            onClick={sync.forget}
            className="rounded-lg border border-white/10 px-2.5 py-1 text-[11px] text-zinc-200 transition-colors hover:bg-white/10"
          >
            Sync again
          </button>
        </div>
      ) : match ? (
        <>
          {match.media ? (
            <div className="flex gap-3">
              <Cover media={match.media} />
              <div className="min-w-0 flex-1">
                <div
                  className="truncate font-semibold text-white"
                  title={aniListTitle(match.media)}
                >
                  {aniListTitle(match.media)}
                </div>
                <div className="text-[11px] text-zinc-500">{aniListDetails(match.media)}</div>
                <div className="mt-1 text-[11px] text-zinc-300">{aniListEntryLabel(match)}</div>
              </div>
            </div>
          ) : (
            <p className="text-zinc-300">No AniList match found.</p>
          )}

          {needsUser ? (
            <p className="mt-2 flex items-center gap-1.5 text-[11px] text-amber-200">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
              {match.media
                ? 'Is this the right entry? Nothing is synced until you confirm.'
                : 'Pick the entry to sync this title.'}
            </p>
          ) : (
            <p className="mt-2 text-[11px] text-zinc-400">
              {aniListPlanLabel(match, isMovie)}
              {match.plan && autoSync ? ` at ${thresholdPct}%` : ''}
            </p>
          )}

          <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
            {match.state === 'unsure' && match.media && (
              <button
                type="button"
                disabled={busy}
                onClick={() => sync.choose(match.media!.id)}
                className="bg-accent text-accent-fg inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold disabled:opacity-60"
              >
                <Check className="h-3 w-3" strokeWidth={2.5} /> Confirm
              </button>
            )}
            {!autoSync && sync.canSync && match.plan && (
              <button
                type="button"
                disabled={busy || !sync.thresholdReached || sync.synced}
                onClick={sync.syncNow}
                className="bg-accent text-accent-fg inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold disabled:opacity-50"
              >
                {busy ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <Check className="h-3 w-3" strokeWidth={2.5} />
                )}
                Update AniList
              </button>
            )}
            <button
              type="button"
              onClick={() => setSearching(true)}
              className="rounded-lg border border-white/10 px-2.5 py-1 text-[11px] text-zinc-200 transition-colors hover:bg-white/10"
            >
              Change
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => sync.choose(null)}
              className="rounded-lg px-2 py-1 text-[11px] text-zinc-500 transition-colors hover:bg-white/10 hover:text-zinc-200"
            >
              Don't sync this title
            </button>
          </div>
        </>
      ) : null}
    </div>
  );
}

interface AniListSearchProps {
  onSearch: (q: string) => Promise<AniListMedia[]>;
  onPick: (mediaId: number) => void;
  onBack: () => void;
}

function AniListSearch({ onSearch, onPick, onBack }: AniListSearchProps) {
  const [q, setQ] = useState('');
  const [results, setResults] = useState<AniListMedia[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!q.trim()) return;
    setLoading(true);
    setFailed(false);
    try {
      setResults(await onSearch(q.trim()));
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div>
      <form onSubmit={(e) => void submit(e)} className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={onBack}
          aria-label="Back"
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-zinc-400 transition-colors hover:bg-white/10 hover:text-white"
        >
          <ChevronLeft className="h-4 w-4" />
        </button>
        <div className="flex flex-1 items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.04] px-2">
          <Search className="h-3.5 w-3.5 shrink-0 text-zinc-500" />
          <input
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => e.stopPropagation()}
            placeholder="Search AniList"
            autoComplete="off"
            data-lpignore="true"
            data-1p-ignore="true"
            className="h-7 w-full bg-transparent text-xs text-white outline-none placeholder:text-zinc-500"
          />
        </div>
      </form>
      <div className="mt-2 max-h-64 space-y-1 overflow-y-auto">
        {loading && (
          <div className="flex items-center gap-2 py-2 text-zinc-400">
            <Loader2 className="h-3.5 w-3.5 animate-spin" /> Searching
          </div>
        )}
        {failed && <p className="py-2 text-amber-200">AniList did not answer. Try again.</p>}
        {results?.length === 0 && <p className="py-2 text-zinc-500">No results.</p>}
        {results?.map((media) => (
          <button
            key={media.id}
            type="button"
            onClick={() => onPick(media.id)}
            className="flex w-full items-center gap-2.5 rounded-lg p-1.5 text-left transition-colors hover:bg-white/10"
          >
            <Cover media={media} />
            <div className="min-w-0">
              <div className="truncate text-xs font-medium text-white">{aniListTitle(media)}</div>
              <div className="text-[11px] text-zinc-500">{aniListDetails(media)}</div>
            </div>
          </button>
        ))}
      </div>
    </div>
  );
}
