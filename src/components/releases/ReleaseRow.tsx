import { AlertTriangle, ArrowLeftRight, Download, HardDrive, Sparkles } from 'lucide-react';
import { useFeatures } from '../../hooks/useFeatures';
import { Release, SeasonChoice } from '../../types';
import { formatGB } from '../../utils/downloads';
import {
  describeContent,
  describeLanguage,
  describeQuality,
  formatNeededSize,
  formatUploadDate,
  getReleaseActionLabel,
  isPartOfPack,
  listProblems,
} from '../../utils/releases';
import { MetaLine } from '../ui/MetaLine';

interface ReleaseRowProps {
  release: Release;
  season: SeasonChoice;
  needsSubtitles: boolean;
  isDownloading: boolean;
  /** True when picking a release replaces an already-installed movie or season. */
  isReplacing?: boolean;
  /** The Best choice card above the list. */
  isBest?: boolean;
  /** Something worth knowing about the choice, such as a better release that does not fit. */
  note?: string | null;
  onPick: (release: Release) => void;
}

/** One release with everything worth knowing, the same in the list and as Best choice. */
export function ReleaseRow({
  release,
  season,
  needsSubtitles,
  isDownloading,
  isReplacing = false,
  isBest = false,
  note,
  onPick,
}: ReleaseRowProps) {
  const actionLabel = getReleaseActionLabel(isDownloading, isReplacing);
  const actionVerb = isReplacing ? 'Replace' : 'Download';
  const language = useFeatures().subtitleLanguage.name;
  const facts = [
    describeContent(release),
    ...describeLanguage(release, needsSubtitles, language),
  ].filter(Boolean);
  const origin = [
    release.group,
    release.indexer,
    release.uploadedAt && formatUploadDate(release.uploadedAt),
  ].filter(Boolean);

  const problems = listProblems(release, language);
  const isPart = isPartOfPack(release, season);
  const hasNotes = isPart || Boolean(note) || problems.length > 0;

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
      <div className="flex items-center gap-3">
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
              {formatNeededSize(release, season)}
            </span>
            <span className="tabular-nums text-zinc-400 sm:hidden">{release.seeders} seeders</span>
            {isPart && (
              <span className="text-zinc-400">
                Only {release.packSize ? 'this special' : `Season ${season}`} of the{' '}
                {formatGB(release.sizeGB)} pack
              </span>
            )}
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
          <div className="font-semibold text-zinc-100">{formatNeededSize(release, season)}</div>
          <div className="mt-0.5 text-[11px] text-zinc-400">{release.seeders} seeders</div>
        </div>

        <button
          onClick={() => onPick(release)}
          disabled={isDownloading || release.problems.includes('tooBig')}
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
      <div className="mt-2 font-mono text-[11px] text-zinc-500">
        <p className="wrap-anywhere max-sm:line-clamp-2">{release.title}</p>
      </div>
    </div>
  );
}
