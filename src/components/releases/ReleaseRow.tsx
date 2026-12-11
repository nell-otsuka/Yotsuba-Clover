import { useState } from 'react';
import { AlertTriangle, ChevronDown, Download } from 'lucide-react';
import { Release } from '../../types';
import { formatGB } from '../../utils/downloads';
import {
  describeContent,
  describeLanguage,
  describeQuality,
  listProblems,
} from '../../utils/releases';

interface ReleaseRowProps {
  release: Release;
  season: number | null;
  needsSubtitles: boolean;
  isDownloading: boolean;
  onPick: (release: Release) => void;
}

export function ReleaseRow({
  release,
  season,
  needsSubtitles,
  isDownloading,
  onPick,
}: ReleaseRowProps) {
  const [showName, setShowName] = useState(false);
  const facts = [describeContent(release), ...describeLanguage(release, needsSubtitles)].filter(Boolean);
  const origin = [release.group, release.indexer].filter(Boolean).join(' · ');

  return (
    <li className="rounded-xl border border-white/[0.08] bg-white/[0.025] p-3 transition-colors hover:border-white/20 hover:bg-white/[0.05]">
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 text-xs">
            <span className="shrink-0 rounded bg-white/10 px-1.5 py-0.5 text-[11px] font-semibold text-white">
              {describeQuality(release)}
            </span>
            {release.source && <span className="shrink-0 text-zinc-200">{release.source}</span>}
            <span className="min-w-0 truncate text-zinc-500">{origin}</span>
          </div>
          <div className="mt-1.5 text-xs text-zinc-300">{facts.join(' · ')}</div>
          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px]">
            <span className="tabular-nums text-zinc-400 sm:hidden">
              {formatGB(release.needsGB)} · {release.seeders} seeders
            </span>
            {release.seasons.length > 1 && (
              <span className="text-zinc-400">Downloads only Season {season}</span>
            )}
            {listProblems(release).map((problem) => (
              <span key={problem} className="inline-flex items-center gap-1 text-amber-300">
                <AlertTriangle className="h-3 w-3" />
                {problem}
              </span>
            ))}
            <button
              aria-expanded={showName}
              onClick={() => setShowName((v) => !v)}
              className="inline-flex items-center gap-0.5 text-zinc-500 transition-colors hover:text-zinc-200"
            >
              Full name
              <ChevronDown
                className={`h-3 w-3 transition-transform duration-150 ${showName ? 'rotate-180' : ''}`}
              />
            </button>
          </div>
        </div>

        <div className="hidden w-20 shrink-0 text-right text-xs tabular-nums sm:block">
          <div className="font-semibold text-zinc-100">{formatGB(release.needsGB)}</div>
          <div className="mt-0.5 text-[11px] text-zinc-400">{release.seeders} seeders</div>
        </div>

        <button
          onClick={() => onPick(release)}
          disabled={isDownloading || release.problems.includes('tooBig')}
          aria-label={`Download ${release.title}`}
          className="inline-flex h-9 w-9 shrink-0 items-center justify-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.06] text-xs font-semibold text-white transition-colors enabled:hover:bg-white/15 disabled:opacity-40 sm:w-32"
        >
          <Download className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">{isDownloading ? 'Downloading' : 'Download'}</span>
        </button>
      </div>
      {showName && (
        <div className="mt-2 break-all border-t border-white/[0.06] pt-2 font-mono text-[11px] text-zinc-400">
          {release.title}
        </div>
      )}
    </li>
  );
}
