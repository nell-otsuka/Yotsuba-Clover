import { FormEvent, useState } from 'react';
import { AlertTriangle, Check, ChevronLeft, Loader2, Search } from 'lucide-react';
import { AniListMedia, AniListMatchResponse } from '../../api/anilistApi';
import { useAniListSync } from '../../hooks/useAniListSync';
import {
  aniListDetails,
  aniListEntryLabel,
  aniListPlanLabel,
  aniListTitle,
} from '../../utils/anilist';

interface AniListPanelProps {
  sync: ReturnType<typeof useAniListSync>;
  isMovie: boolean;
  autoSync: boolean;
  thresholdPct: number;
  /** Follows the player controls, so the tab hides when the mouse is idle. */
  controlsVisible: boolean;
}

const BUTTON =
  'rounded-lg border border-white/10 px-2.5 py-1 text-[11px] text-zinc-200 transition-colors hover:bg-white/10 disabled:opacity-50';
const PRIMARY =
  'bg-accent text-accent-fg inline-flex items-center gap-1 rounded-lg border border-transparent px-2.5 py-1 text-[11px] font-semibold disabled:opacity-50';

function Cover({ media, size }: { media?: AniListMedia; size: 'sm' | 'md' }) {
  const box = size === 'md' ? 'h-14 w-10' : 'h-10 w-7';
  return media?.cover ? (
    <img src={media.cover} alt="" className={`${box} shrink-0 rounded-md object-cover`} />
  ) : (
    <div className={`${box} shrink-0 rounded-md bg-white/[0.06]`} />
  );
}

function summaryOf(match: AniListMatchResponse | null, loading: boolean, error: string | null) {
  if (loading && !match) return 'Checking';
  if (error) return 'Unavailable';
  if (!match) return '';
  if (match.state === 'ignored') return 'Not synced';
  if (match.state === 'unsure') return 'Confirm match';
  if (match.state === 'none') return 'No match';
  return aniListEntryLabel(match);
}

/** A small tab at the top of the player. It shows the AniList state and opens on hover. */
export function AniListPanel({
  sync,
  isMovie,
  autoSync,
  thresholdPct,
  controlsVisible,
}: AniListPanelProps) {
  const { match, loading, error, busy } = sync;
  const [hovered, setHovered] = useState(false);
  const [searching, setSearching] = useState(false);
  const open = hovered || searching;
  const needsUser = match?.state === 'unsure' || match?.state === 'none';

  if (!match && !loading && !error) return null;

  const stop = (e: { stopPropagation: () => void }) => e.stopPropagation();

  return (
    <div
      onClick={stop}
      onDoubleClick={stop}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      className={`absolute left-1/2 top-0 z-30 flex w-72 max-w-[calc(100%-2rem)] -translate-x-1/2 flex-col items-center transition-opacity duration-200 ${
        controlsVisible || open ? 'opacity-100' : 'pointer-events-none opacity-0'
      }`}
    >
      <button
        type="button"
        onClick={() => setHovered((v) => !v)}
        aria-expanded={open}
        className="flex max-w-full items-center gap-1.5 rounded-b-xl border border-t-0 border-white/15 bg-[#111117]/90 px-3 py-1 text-[11px] text-zinc-300 shadow-2xl backdrop-blur-md"
      >
        <span className="font-semibold text-white">AniList</span>
        <span className="text-zinc-600">·</span>
        {loading && !match ? (
          <Loader2 className="h-3 w-3 shrink-0 animate-spin text-zinc-400" />
        ) : needsUser ? (
          <AlertTriangle className="h-3 w-3 shrink-0 text-amber-300" />
        ) : null}
        <span className={`truncate ${needsUser ? 'text-amber-200' : ''}`}>
          {summaryOf(match, loading, error)}
        </span>
      </button>

      {open && (
        <div className="popover-down-enter mt-1.5 w-full rounded-xl border border-white/15 bg-[#111117] p-2.5 text-xs shadow-2xl">
          {searching ? (
            <AniListSearch
              onSearch={sync.search}
              onPick={(id) => {
                setSearching(false);
                sync.choose(id);
              }}
              onBack={() => setSearching(false)}
            />
          ) : error ? (
            <p className="text-zinc-300">AniList did not answer. Nothing is synced for now.</p>
          ) : match?.state === 'ignored' ? (
            <div className="flex items-center justify-between gap-2">
              <span className="text-zinc-300">Not synced for this title</span>
              <button type="button" onClick={sync.forget} className={BUTTON}>
                Sync again
              </button>
            </div>
          ) : match ? (
            <>
              {match.media ? (
                <div className="flex gap-2.5">
                  <Cover media={match.media} size="md" />
                  <div className="min-w-0 flex-1">
                    <div
                      className="truncate font-medium text-white"
                      title={aniListTitle(match.media)}
                    >
                      {aniListTitle(match.media)}
                    </div>
                    <div className="text-[11px] text-zinc-500">{aniListDetails(match.media)}</div>
                    <div className="mt-0.5 text-[11px] text-zinc-300">
                      {aniListEntryLabel(match)}
                    </div>
                  </div>
                </div>
              ) : (
                <p className="text-zinc-300">No AniList entry found for this title.</p>
              )}

              <p className={`mt-2 text-[11px] ${needsUser ? 'text-amber-200' : 'text-zinc-400'}`}>
                {needsUser
                  ? match.media
                    ? 'Nothing is synced until you confirm this entry.'
                    : 'Pick the entry to sync this title.'
                  : `${aniListPlanLabel(match, isMovie)}${match.plan && autoSync ? ` at ${thresholdPct}%` : ''}`}
              </p>

              <div className="mt-2 flex flex-wrap items-center gap-1.5">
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
                    Update AniList
                  </button>
                )}
                <button type="button" onClick={() => setSearching(true)} className={BUTTON}>
                  Change
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => sync.choose(null)}
                  className="rounded-lg border border-transparent px-2 py-1 text-[11px] text-zinc-500 transition-colors hover:bg-white/10 hover:text-zinc-200"
                >
                  Don't sync
                </button>
              </div>
            </>
          ) : null}
        </div>
      )}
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
      <div className="mt-2 max-h-56 space-y-0.5 overflow-y-auto">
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
              <div className="truncate text-xs text-white">{aniListTitle(media)}</div>
              <div className="text-[11px] text-zinc-500">{aniListDetails(media)}</div>
            </div>
          </button>
        ))}
      </div>
    </div>
  );
}
