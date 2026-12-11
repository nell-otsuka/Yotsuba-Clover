import { useId, useState } from 'react';
import { AlertTriangle, ChevronDown } from 'lucide-react';
import { Download } from '../../types';
import {
  describeNumbers,
  describeStep,
  formatEpisodes,
  getProgress,
  isRunning,
  needsAttention,
} from '../../utils/downloads';
import { ActionMenu } from '../ui/ActionMenu';
import { DownloadActions, listActions } from './downloadActions';
import { EpisodeProgressList } from './EpisodeProgressList';

interface DownloadCardProps {
  download: Download;
  /** Missing for people who can only look. */
  actions?: DownloadActions;
  /** Shows the poster and the title, for lists with different titles. */
  onOpen?: (download: Download) => void;
}

export function DownloadCard({ download, actions, onOpen }: DownloadCardProps) {
  const [expanded, setExpanded] = useState(false);
  const detailsId = useId();
  const { season, episodes, release, releaseCount } = download;
  const progressPct = getProgress(download);
  const isProblem = needsAttention(download);
  const running = isRunning(download);
  const numbers = running ? describeNumbers(download) : '';
  const { main, menu } = actions ? listActions(download, actions) : { main: null, menu: [] };
  const part = [
    season !== null && `Season ${season}`,
    episodes.length > 0 && formatEpisodes(episodes.map((e) => e.number)),
  ]
    .filter(Boolean)
    .join(' · ');

  const mainButton = (className: string) =>
    main && (
      <button
        onClick={main.onSelect}
        className={`bg-accent text-accent-fg h-9 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl px-3 text-xs font-semibold ${className}`}
      >
        <main.icon className="h-3.5 w-3.5" />
        {main.label}
      </button>
    );

  return (
    <article
      aria-label={[download.title, part].filter(Boolean).join(', ')}
      className="glass-panel relative flex gap-4 rounded-2xl p-4 focus-within:z-10"
    >
      {onOpen && (
        <button
          onClick={() => onOpen(download)}
          aria-label={`Open ${download.title}`}
          className="h-24 w-16 shrink-0 overflow-hidden rounded-xl border border-white/10 bg-zinc-900"
        >
          {download.poster && (
            <img src={download.poster} alt="" className="h-full w-full object-cover" />
          )}
        </button>
      )}

      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            {onOpen && (
              <button
                onClick={() => onOpen(download)}
                className="block max-w-full truncate text-left font-display text-base font-bold text-white hover:underline"
              >
                {download.title}
              </button>
            )}
            {part && <div className="truncate text-xs text-zinc-400">{part}</div>}
            <div
              role="status"
              className={`mt-1 flex items-center gap-2 text-sm font-semibold ${
                isProblem ? 'text-amber-200' : 'text-white'
              }`}
            >
              {isProblem ? (
                <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-400" />
              ) : (
                running && <span className="bg-accent h-2 w-2 shrink-0 animate-pulse rounded-full" />
              )}
              <span className="tabular-nums">
                {describeStep(download)}
                {progressPct !== undefined && ` · ${progressPct}%`}
              </span>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {mainButton('hidden sm:inline-flex')}
            <ActionMenu ariaLabel={`More actions for ${download.title}`} actions={menu} />
          </div>
        </div>

        {download.reason && (
          <p className="mt-1.5 text-xs leading-relaxed text-zinc-300">{download.reason}</p>
        )}
        {download.note && (
          <p className="mt-1.5 text-xs leading-relaxed text-zinc-400">{download.note}</p>
        )}

        {(progressPct !== undefined || download.step === 'importing') && (
          <div
            role="progressbar"
            aria-label="Progress"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={progressPct}
            className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-white/10"
          >
            <div
              className="bg-accent h-full rounded-full transition-[width] duration-500"
              style={{ width: `${download.step === 'importing' ? 100 : (progressPct ?? 0)}%` }}
            />
          </div>
        )}

        {mainButton('mt-3 inline-flex w-full sm:hidden')}

        {(numbers || release) && (
          <div className="mt-2 flex items-start justify-between gap-3 text-[11px]">
            <span className="tabular-nums text-zinc-400">{numbers}</span>
            {release && (
              <button
                aria-expanded={expanded}
                aria-controls={detailsId}
                onClick={() => setExpanded((v) => !v)}
                className="inline-flex shrink-0 items-center gap-1 font-medium text-zinc-400 transition-colors hover:text-white"
              >
                Details
                <ChevronDown
                  className={`h-3.5 w-3.5 transition-transform duration-150 ${
                    expanded ? 'rotate-180' : ''
                  }`}
                />
              </button>
            )}
          </div>
        )}

        {expanded && release && (
          <div id={detailsId} className="mt-2.5 flex flex-col gap-3 border-t border-white/[0.07] pt-3">
            {download.choice && (
              <p className="text-xs text-zinc-300">
                <span className="text-zinc-500">Chosen for </span>
                {download.choice}
              </p>
            )}
            <p className="break-all font-mono text-[11px] text-zinc-400">
              {release.title}
              {releaseCount > 1 && ` + ${releaseCount - 1} more`}
            </p>
            {running && <EpisodeProgressList episodes={episodes} />}
          </div>
        )}
      </div>
    </article>
  );
}
