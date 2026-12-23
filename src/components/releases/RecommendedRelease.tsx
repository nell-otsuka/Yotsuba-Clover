import { Release } from '../../types';
import { ReleaseRow } from './ReleaseRow';

interface RecommendedReleaseProps {
  release: Release | undefined;
  isSearching: boolean;
  season: number | null;
  needsSubtitles: boolean;
  isDownloading: boolean;
  isReplacing?: boolean;
  /** Says when a better release does not fit on the disk. */
  note: string | null;
  onPick: (release: Release) => void;
}

/** Placeholders keep about the height of a card, so the list below moves little when the search ends. */
const BOX = 'flex h-[124px] shrink-0 rounded-xl border px-4 py-3';

export function RecommendedRelease({
  release,
  isSearching,
  season,
  needsSubtitles,
  isDownloading,
  isReplacing = false,
  note,
  onPick,
}: RecommendedReleaseProps) {
  if (isSearching) {
    return (
      <div
        className={`${BOX} animate-pulse flex-col justify-center gap-2.5 border-white/[0.08] bg-white/[0.03]`}
      >
        <div className="h-3 w-28 rounded bg-white/10" />
        <div className="h-3 w-3/5 rounded bg-white/10" />
        <div className="h-3 w-2/5 rounded bg-white/[0.06]" />
      </div>
    );
  }

  if (!release) {
    return (
      <div className={`${BOX} flex-col justify-center border-white/[0.08] bg-white/[0.03]`}>
        <div className="text-sm font-semibold text-white">No best choice</div>
        <p className="mt-1 line-clamp-2 text-xs text-zinc-400">
          {note ?? 'None has 1080p, original audio and enough seeders.'}
        </p>
      </div>
    );
  }

  return (
    <ReleaseRow
      release={release}
      season={season}
      needsSubtitles={needsSubtitles}
      isDownloading={isDownloading}
      isReplacing={isReplacing}
      isBest
      note={note}
      onPick={onPick}
    />
  );
}
