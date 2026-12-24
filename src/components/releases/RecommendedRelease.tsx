import { Release, SeasonChoice } from '../../types';
import { ReleaseRow } from './ReleaseRow';

interface RecommendedReleaseProps {
  release: Release | undefined;
  season: SeasonChoice;
  needsSubtitles: boolean;
  isDownloading: boolean;
  isReplacing?: boolean;
  /** Says when a better release does not fit on the disk. */
  note: string | null;
  onPick: (release: Release) => void;
}

export function RecommendedRelease({
  release,
  season,
  needsSubtitles,
  isDownloading,
  isReplacing = false,
  note,
  onPick,
}: RecommendedReleaseProps) {
  if (!release) {
    return (
      <div className="flex h-[124px] shrink-0 flex-col justify-center rounded-xl border border-white/[0.08] bg-white/[0.03] px-4 py-3">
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
