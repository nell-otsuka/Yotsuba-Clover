import { useId, useState } from 'react';
import { AlertTriangle, ChevronDown, ChevronUp, Info } from 'lucide-react';
import { useFeatures } from '../../hooks/useFeatures';
import type { Download } from '../../types';
import {
  describeEpisodes,
  describeNumbers,
  describePart,
  describeStep,
  formatEpisodeProgressSummary,
  getProgress,
  hasEpisodeProgressDetails,
  isRunning,
  needsAttention,
} from '../../utils/downloads';
import { shownNumber } from '../../utils/format';
import { ActionMenu } from '../ui/ActionMenu';
import type { MenuAction } from '../ui/ActionMenu';
import { useContextMenuTrigger } from '../ui/contextMenuTrigger';
import { MediaImage } from '../ui/MediaImage';
import { MetaLine } from '../ui/MetaLine';
import { listActions } from './downloadActions';
import type { DownloadActions } from './downloadActions';
import { EpisodeProgressList } from './EpisodeProgressList';

interface DownloadCardProps {
  download: Download;
  /** Missing for people who can only look. */
  actions?: DownloadActions;
  /** Shows the poster and the title, for lists with different titles. */
  onOpen?: (download: Download) => void;
}

function DownloadActionButton({ action, look }: { action: MenuAction; look: string }) {
  const Icon = action.icon;
  return (
    <button
      type="button"
      onClick={action.onSelect}
      className={`inline-flex h-9 flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl px-3 text-xs font-semibold ${look}`}
    >
      <Icon className="h-3.5 w-3.5" />
      {action.label}
    </button>
  );
}

function DownloadActionButtons({
  main,
  second,
  className,
}: {
  main: MenuAction | null;
  second?: MenuAction;
  className: string;
}) {
  if (!main) return null;
  return (
    <div className={`gap-2 ${className}`}>
      <DownloadActionButton action={main} look="bg-accent text-accent-fg" />
      {second && (
        <DownloadActionButton
          action={second}
          look="glass-pill text-zinc-200 transition-colors hover:text-white"
        />
      )}
    </div>
  );
}

function DownloadPosterButton({
  download,
  className,
  onOpen,
}: {
  download: Download;
  className: string;
  onOpen: (download: Download) => void;
}) {
  return (
    <button
      type="button"
      onClick={() => onOpen(download)}
      aria-label={`Open ${download.title}`}
      className={`shrink-0 overflow-hidden border border-white/10 bg-zinc-900 transition-colors hover:border-white/25 ${className}`}
    >
      <MediaImage src={download.poster} />
    </button>
  );
}

function DownloadStatusRow({
  download,
  language,
  progressPct,
  isProblem,
  running,
}: {
  download: Download;
  language: string;
  progressPct?: number;
  isProblem: boolean;
  running: boolean;
}) {
  return (
    <div
      role="status"
      className={`mt-0.5 flex items-center gap-2 text-sm font-semibold ${
        isProblem ? 'text-amber-200' : 'text-white'
      }`}
    >
      {isProblem ? (
        <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-400" />
      ) : (
        running && <span className="bg-accent h-2 w-2 shrink-0 animate-pulse rounded-full" />
      )}
      <span>{describeStep(download, language)}</span>
      {progressPct !== undefined && (
        <span className="font-medium tabular-nums text-zinc-400">{progressPct}%</span>
      )}
    </div>
  );
}

function DownloadEpisodeDetails({ download }: { download: Download }) {
  const [episodesOpen, setEpisodesOpen] = useState(false);
  const episodeListId = useId();
  const { episodes, season } = download;
  const Icon = episodesOpen ? ChevronUp : ChevronDown;

  return (
    <div className="mt-2">
      <div className="flex items-center justify-between gap-3">
        <span className="text-[11px] tabular-nums text-zinc-400">
          {formatEpisodeProgressSummary(episodes)}
        </span>
        <button
          type="button"
          aria-expanded={episodesOpen}
          aria-controls={episodeListId}
          onClick={() => setEpisodesOpen((open) => !open)}
          className="-mr-2 inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border border-transparent px-2 py-1 text-[11px] font-medium text-zinc-300 transition-colors hover:border-white/10 hover:bg-white/5 hover:text-white"
        >
          {episodesOpen ? 'Hide Details' : 'Show Details'}
          <Icon className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>
      {episodesOpen && (
        <div className="mt-2.5">
          <EpisodeProgressList
            id={episodeListId}
            episodes={episodes.map((e) => ({
              ...e,
              number: shownNumber(download, e.number, season ?? 1),
            }))}
          />
        </div>
      )}
    </div>
  );
}

function DownloadReleaseLine({
  release,
  releaseCount,
}: {
  release: NonNullable<Download['release']>;
  releaseCount: number;
}) {
  return (
    <p title={release.title} className="mt-1 flex gap-x-2 text-[11px] text-zinc-400">
      <span className="truncate font-mono">{release.title}</span>
      {releaseCount > 1 && (
        <span className="shrink-0 text-zinc-500">
          and {releaseCount - 1} more {releaseCount === 2 ? 'release' : 'releases'}
        </span>
      )}
    </p>
  );
}

function DownloadProgressBar({
  step,
  progressPct,
}: {
  step: Download['step'];
  progressPct?: number;
}) {
  if (progressPct === undefined && step !== 'importing') return null;
  return (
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
        style={{ width: `${step === 'importing' ? 100 : (progressPct ?? 0)}%` }}
      />
    </div>
  );
}

function DownloadMissingNotice({ download }: { download: Download }) {
  if (!download.missing || download.season === null) return null;
  return (
    <p className="mt-1.5 text-xs leading-relaxed text-amber-200">
      {describeEpisodes(download.missing, download.season, download.joined)}{' '}
      {download.missing.length === 1 ? 'was' : 'were'} not in the release
    </p>
  );
}

export function DownloadCard({ download, actions, onOpen }: DownloadCardProps) {
  const language = useFeatures().subtitleLanguage.name;
  const { season, episodes, release, releaseCount, joined } = download;
  const progressPct = getProgress(download);
  const isProblem = needsAttention(download);
  const running = isRunning(download);
  const numbers = running && !download.isCancelling ? describeNumbers(download) : [];
  const showEpisodeDetails = !download.isCancelling && hasEpisodeProgressDetails(download);
  const { main, second, menu } = actions
    ? listActions(download, actions)
    : { main: null, menu: [] };
  const part =
    season === null
      ? ['Movie']
      : describePart(
          season,
          download.alsoSeasons,
          episodes.map((e) => e.number),
          joined
        );
  const contextHandlers = useContextMenuTrigger(() => {
    const contextActions: MenuAction[] = [
      ...(onOpen ? [{ label: 'Open Details', icon: Info, onSelect: () => onOpen(download) }] : []),
      ...(main ? [main] : []),
      ...(second ? [second] : []),
      ...menu,
    ];
    return contextActions.length > 0
      ? { title: download.title, subtitle: part.join(' '), actions: contextActions }
      : null;
  });

  return (
    <article
      {...contextHandlers}
      aria-label={[download.title, ...part].join(', ')}
      className="context-menu-target glass-panel relative flex flex-col gap-3 rounded-2xl p-3.5 has-[:focus-visible]:z-10 sm:flex-row sm:gap-4 sm:p-4"
    >
      {onOpen && (
        <DownloadPosterButton
          download={download}
          onOpen={onOpen}
          className="hidden h-24 w-16 rounded-xl sm:block"
        />
      )}

      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-3">
          {onOpen && (
            <DownloadPosterButton
              download={download}
              onOpen={onOpen}
              className="h-18 w-12 rounded-lg sm:hidden"
            />
          )}
          <div className="min-w-0 flex-1">
            {onOpen && (
              <button
                type="button"
                onClick={() => onOpen(download)}
                className="block max-w-full truncate text-left font-display text-base font-bold text-white hover:underline"
              >
                {download.title}
              </button>
            )}
            <MetaLine tight className="h-4 text-xs text-zinc-400">
              {part}
            </MetaLine>
            <DownloadStatusRow
              download={download}
              language={language}
              progressPct={progressPct}
              isProblem={isProblem}
              running={running}
            />
            {release && <DownloadReleaseLine release={release} releaseCount={releaseCount} />}
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <DownloadActionButtons main={main} second={second} className="hidden sm:flex" />
            <ActionMenu ariaLabel={`More actions for ${download.title}`} actions={menu} />
          </div>
        </div>

        <DownloadMissingNotice download={download} />

        {download.reason && (
          <p className="mt-1.5 text-xs leading-relaxed text-zinc-300">{download.reason}</p>
        )}

        <DownloadProgressBar step={download.step} progressPct={progressPct} />

        <DownloadActionButtons main={main} second={second} className="mt-3 flex sm:hidden" />

        {numbers.length > 0 && (
          <MetaLine tight className="mt-2 text-[11px] tabular-nums text-zinc-400">
            {numbers}
          </MetaLine>
        )}

        {showEpisodeDetails && <DownloadEpisodeDetails download={download} />}
      </div>
    </article>
  );
}
