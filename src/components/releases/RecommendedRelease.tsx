import { Download, Sparkles } from 'lucide-react';
import { Release } from '../../types';
import { formatGB } from '../../utils/downloads';
import { describeContent, describeLanguage, describeQuality, listProblems } from '../../utils/releases';

interface RecommendedReleaseProps {
  release: Release | undefined;
  isSearching: boolean;
  /** Why a better release was not chosen. */
  skipped: string | null;
  needsSubtitles: boolean;
  isDownloading: boolean;
  onPick: (release: Release) => void;
}

/** The height never changes, so that the list below stays in place when the search ends. */
const BOX = 'flex h-[104px] shrink-0 rounded-xl border px-4 py-3';

export function RecommendedRelease({
  release,
  isSearching,
  skipped,
  needsSubtitles,
  isDownloading,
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
          {skipped ?? 'None has 1080p, original audio and enough seeders.'}
        </p>
      </div>
    );
  }

  const facts = [
    describeQuality(release),
    release.source,
    describeContent(release),
    ...describeLanguage(release, needsSubtitles),
    ...listProblems(release),
  ];
  const numbers = [
    formatGB(release.needsGB),
    `${release.seeders} seeders`,
    release.group,
    release.indexer,
  ];

  return (
    <div className={`${BOX} items-center gap-3 border-white/25 bg-white/[0.07]`}>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5 text-[11px] font-semibold text-white">
          <Sparkles className="h-3 w-3" />
          Best choice
        </div>
        <div className="mt-1 line-clamp-2 text-xs font-medium leading-snug text-zinc-100">
          {facts.filter(Boolean).join(' · ')}
        </div>
        <div className="mt-1 truncate text-[11px] tabular-nums text-zinc-400">
          {skipped ?? numbers.filter(Boolean).join(' · ')}
        </div>
      </div>
      <button
        onClick={() => onPick(release)}
        disabled={isDownloading}
        className="bg-accent text-accent-fg inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-xl px-4 text-xs font-semibold disabled:opacity-40"
      >
        <Download className="h-3.5 w-3.5" />
        {isDownloading ? 'Downloading' : 'Download'}
      </button>
    </div>
  );
}
