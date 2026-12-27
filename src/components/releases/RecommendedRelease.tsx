import type { JoinedSeasons, SeasonChoice } from '../../types';
import type { ReleaseChoice } from '../../utils/releaseChoices';
import { ReleaseRow } from './ReleaseRow';

interface RecommendedReleaseProps {
  choice: ReleaseChoice | undefined;
  season: SeasonChoice;
  joined?: JoinedSeasons;
  needsSubtitles: boolean;
  isDownloading: boolean;
  isReplacing?: boolean;
  /** Says when a better release does not fit on the disk. */
  note: string | null;
  /** Why there is none. */
  reason: string;
  onChoose?: (choice: ReleaseChoice) => void;
  onPick: (choice: ReleaseChoice) => void;
}

export function RecommendedRelease({
  choice,
  season,
  joined,
  needsSubtitles,
  isDownloading,
  isReplacing = false,
  note,
  reason,
  onChoose,
  onPick,
}: RecommendedReleaseProps) {
  if (!choice) {
    return (
      <div className="flex h-[124px] shrink-0 flex-col justify-center rounded-xl border border-white/[0.08] bg-white/[0.03] px-4 py-3">
        <div className="text-sm font-semibold text-white">No Best Choice</div>
        <p className="mt-1 line-clamp-2 text-xs text-zinc-400">
          {note ?? reason}
        </p>
      </div>
    );
  }

  return (
    <ReleaseRow
      choice={choice}
      season={season}
      joined={joined}
      needsSubtitles={needsSubtitles}
      isDownloading={isDownloading}
      isReplacing={isReplacing}
      isBest
      note={note}
      onChoose={onChoose}
      onPick={onPick}
    />
  );
}
