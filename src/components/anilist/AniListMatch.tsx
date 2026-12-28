import type { ReactNode } from 'react';
import { Check, Loader2 } from 'lucide-react';
import type { AniListMatchResponse } from '../../api/anilistApi';
import type { useAniListSync } from '../../hooks/useAniListSync';
import { useTouchDevice } from '../../hooks/useMediaQuery';
import {
  aniListDetails,
  aniListEntryLabel,
  aniListPlanLabel,
  aniListTitle,
} from '../../utils/anilist';
import { MetaLine } from '../ui/MetaLine';
import { AniListCover, AniListSearch } from './AniListSearch';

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

interface MatchActionsProps {
  sync: AniListMatchProps['sync'];
  match: AniListMatchResponse;
  playing?: AniListMatchProps['playing'];
  onSearching: (searching: boolean) => void;
  onRemove?: () => void;
}

function MatchActions({ sync, match, playing, onSearching, onRemove }: MatchActionsProps) {
  const { busy } = sync;
  const hasConfirm = match.state === 'unsure' && Boolean(match.media);
  const hasUpdate = Boolean(playing && !playing.autoSync && sync.canSync && match.plan);
  const buttonCount = 2 + (hasConfirm ? 1 : 0) + (hasUpdate ? 1 : 0) + (onRemove ? 1 : 0);
  // Up to 3 buttons fit on a single dialog row; 4+ wrap into a balanced 2-column grid
  // with any odd final button spanning full width.
  const roomyLayoutClass =
    buttonCount >= 4
      ? 'roomy:grid-cols-2 roomy:gap-2 roomy:[&>button:last-child:nth-child(odd)]:col-span-2'
      : onRemove
        ? 'whitespace-nowrap roomy:grid-flow-col roomy:[&>button]:px-1! roomy:[&>button]:text-xs!'
        : hasConfirm || hasUpdate
          ? 'whitespace-nowrap roomy:grid-flow-col roomy:[&>button]:px-1!'
          : 'whitespace-nowrap roomy:grid-flow-col roomy:auto-cols-fr roomy:gap-2 roomy:[&>button]:px-1!';

  return (
    <div className={`mt-2 flex flex-wrap items-center gap-1.5 roomy:mt-4 roomy:grid ${roomyLayoutClass}`}>
      {hasConfirm && (
        <button
          type="button"
          disabled={busy}
          onClick={() => sync.choose(match.media!.id)}
          className={PRIMARY}
        >
          <Check className="h-3 w-3" strokeWidth={2.5} /> Confirm
        </button>
      )}
      {hasUpdate && (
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
  );
}

interface MatchContentProps {
  sync: AniListMatchProps['sync'];
  match: AniListMatchResponse;
  isMovie: boolean;
  season?: string;
  playing?: AniListMatchProps['playing'];
  editor?: ReactNode;
  onSearching: (searching: boolean) => void;
  onRemove?: () => void;
}

function MatchContent({
  sync,
  match,
  isMovie,
  season,
  playing,
  editor,
  onSearching,
  onRemove,
}: MatchContentProps) {
  const isUnsure = match.state === 'unsure' && Boolean(match.media);
  const planLabel = playing && match.media ? describePlan(match, isMovie, sync, playing) : '';

  return (
    <>
      {match.media ? (
        <div className="flex gap-2.5">
          <AniListCover media={match.media} size="md" />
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

      <MatchActions
        sync={sync}
        match={match}
        playing={playing}
        onSearching={onSearching}
        onRemove={onRemove}
      />
    </>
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
  editorRows = 0,
  onRemove,
}: AniListMatchProps) {
  const touch = useTouchDevice();
  const { match, error, disconnected } = sync;

  if (searching) {
    return (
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
    );
  }
  if (disconnected) {
    return <p className="text-zinc-300">{error || 'AniList disconnected. Reconnect in Settings.'}</p>;
  }
  if (error) {
    return (
      <div className="flex items-center justify-between gap-3">
        <span className="text-zinc-300">{error}</span>
        <button type="button" onClick={sync.reload} className={`${BUTTON} shrink-0`}>
          Try Again
        </button>
      </div>
    );
  }
  if (match?.state === 'ignored') {
    return (
      <div className="flex items-center justify-between gap-2">
        <span className="text-zinc-300">Not synced for this title</span>
        <button type="button" onClick={sync.forget} className={BUTTON}>
          Sync Again
        </button>
      </div>
    );
  }
  if (!match) {
    return <EntrySkeleton rows={editorRows} hasNote={Boolean(playing)} />;
  }
  return (
    <MatchContent
      sync={sync}
      match={match}
      isMovie={isMovie}
      season={season}
      playing={playing}
      editor={editor}
      onSearching={onSearching}
      onRemove={onRemove}
    />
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
