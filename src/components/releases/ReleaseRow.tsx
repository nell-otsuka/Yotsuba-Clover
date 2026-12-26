import {
  AlertTriangle,
  ArrowLeftRight,
  Download,
  HardDrive,
  ListChecks,
  Sparkles,
} from 'lucide-react';
import { useFeatures } from '../../hooks/useFeatures';
import { SeasonChoice } from '../../types';
import { formatEpisodes } from '../../utils/downloads';
import {
  describeChoice,
  describePack,
  formatNeededSize,
  ReleaseChoice,
} from '../../utils/releaseChoices';
import {
  describeLanguage,
  describeQuality,
  formatUploadDate,
  getReleaseActionLabel,
  listProblems,
} from '../../utils/releases';
import { MetaLine } from '../ui/MetaLine';

interface ReleaseRowProps {
  choice: ReleaseChoice;
  season: SeasonChoice;
  needsSubtitles: boolean;
  isDownloading: boolean;
  /** True when picking a release replaces an already-installed movie or season. */
  isReplacing?: boolean;
  /** The Best choice card above the list. */
  isBest?: boolean;
  /** Something worth knowing about the choice, such as a better release that does not fit. */
  note?: string | null;
  /** Missing when there is only one episode to download. */
  onChoose?: (choice: ReleaseChoice) => void;
  onPick: (choice: ReleaseChoice) => void;
}

/** One choice with everything worth knowing, the same in the list and as Best choice. */
export function ReleaseRow({
  choice,
  season,
  needsSubtitles,
  isDownloading,
  isReplacing = false,
  isBest = false,
  note,
  onChoose,
  onPick,
}: ReleaseRowProps) {
  const [{ release }] = choice.picks;
  const isTogether = choice.picks.length > 1;
  const actionLabel = getReleaseActionLabel(isDownloading, isReplacing);
  const actionVerb = isReplacing ? 'Replace' : 'Download';
  const language = useFeatures().subtitleLanguage.name;
  const facts = [
    describeChoice(choice, season),
    isTogether && `${choice.picks.length} releases`,
    ...describeLanguage(release, needsSubtitles, language),
  ].filter(Boolean);
  const origin = [
    [...new Set(choice.picks.map((p) => p.release.group))].filter(Boolean).join(', '),
    release.indexer,
    !isTogether && release.uploadedAt && formatUploadDate(release.uploadedAt),
  ].filter(Boolean);

  const problems = [
    choice.missing.length > 0 && `Without ${formatEpisodes(choice.missing, season as number)}`,
    ...listProblems(choice.problems, season, language),
    choice.isTooBig && 'Not enough space',
  ].filter((problem) => typeof problem === 'string');
  const pack = describePack(choice);
  const hasNotes = Boolean(pack) || Boolean(note) || problems.length > 0;

  return (
    <div
      className={`rounded-xl border p-3 transition-colors ${
        isBest
          ? 'border-white/25 bg-white/[0.07]'
          : 'border-white/[0.08] bg-white/[0.025] hover:border-white/20 hover:bg-white/[0.05]'
      }`}
    >
      {isBest && (
        <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold text-white">
          <Sparkles className="h-3 w-3" />
          Best Choice
        </div>
      )}
      <div className="flex gap-3 sm:items-center">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 text-xs">
            <span className="shrink-0 rounded bg-white/10 px-1.5 py-0.5 text-[11px] font-semibold text-white">
              {describeQuality(release)}
            </span>
            {release.source && <span className="shrink-0 text-zinc-200">{release.source}</span>}
            <MetaLine tight className="h-4 text-zinc-500">
              {origin}
            </MetaLine>
          </div>
          <MetaLine tight className="mt-1.5 text-xs text-zinc-300">
            {facts}
          </MetaLine>
          <div
            className={`mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] ${hasNotes ? '' : 'sm:hidden'}`}
          >
            <span className="font-semibold tabular-nums text-zinc-100 sm:hidden">
              {formatNeededSize(choice)}
            </span>
            <span className="tabular-nums text-zinc-400 sm:hidden">{choice.seeders} seeders</span>
            {pack && <span className="text-zinc-400">{pack}</span>}
            {note && (
              <span className="inline-flex items-center gap-1 text-amber-300">
                <HardDrive className="h-3 w-3 shrink-0" />
                {note}
              </span>
            )}
            {problems.map((problem) => (
              <span key={problem} className="inline-flex items-center gap-1 text-amber-300">
                <AlertTriangle className="h-3 w-3" />
                {problem}
              </span>
            ))}
          </div>
        </div>

        <div className="hidden w-20 shrink-0 text-right text-xs tabular-nums sm:block">
          <div className="font-semibold text-zinc-100">{formatNeededSize(choice)}</div>
          <div className="mt-0.5 text-[11px] text-zinc-400">{choice.seeders} seeders</div>
        </div>

        {/* Beside each other, or below each other on a phone */}
        <div className="flex shrink-0 gap-2 max-sm:flex-col-reverse">
          {onChoose && (
            <button
              type="button"
              onClick={() => onChoose(choice)}
              aria-label={season === 0 ? 'Choose Specials' : 'Choose Episodes'}
              title={season === 0 ? 'Choose Specials' : 'Choose Episodes'}
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-white/15 bg-white/[0.06] text-white transition-colors hover:bg-white/15 max-sm:h-11 max-sm:w-11"
            >
              <ListChecks className="h-4 w-4" />
            </button>
          )}
          <button
            type="button"
            onClick={() => onPick(choice)}
            disabled={isDownloading || choice.isTooBig}
            aria-label={`${actionVerb} ${release.title}`}
            className={`inline-flex h-9 w-9 max-sm:h-11 max-sm:w-11 shrink-0 items-center justify-center gap-1.5 rounded-xl border text-xs font-semibold transition-colors disabled:opacity-40 sm:w-32 ${
              isBest
                ? 'bg-accent text-accent-fg border-transparent'
                : 'border-white/15 bg-white/[0.06] text-white enabled:hover:bg-white/15'
            }`}
          >
            {isReplacing ? (
              <ArrowLeftRight className="h-3.5 w-3.5" />
            ) : (
              <Download className="h-3.5 w-3.5" />
            )}
            <span className="hidden sm:inline">{actionLabel}</span>
          </button>
        </div>
      </div>
      <div className="mt-2 font-mono text-[11px] text-zinc-500">
        <p className="wrap-anywhere max-sm:line-clamp-2">
          {release.title}
          {isTogether && <span className="font-sans"> and {choice.picks.length - 1} more</span>}
        </p>
      </div>
    </div>
  );
}
