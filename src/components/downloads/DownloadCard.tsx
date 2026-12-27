import { useId, useState } from 'react';
import { AlertTriangle, ChevronDown, ChevronUp } from 'lucide-react';
import type { Download } from '../../types';
import {
  describeNumbers,
  describePart,
  describeStep,
  formatEpisodeProgressSummary,
  describeEpisodes,
  getProgress,
  hasEpisodeProgressDetails,
  isRunning,
  needsAttention,
} from '../../utils/downloads';
import { shownNumber } from '../../utils/format';
import { ActionMenu, MenuAction } from '../ui/ActionMenu';
import { useFeatures } from '../../hooks/useFeatures';
import { MediaImage } from '../ui/MediaImage';
import { MetaLine } from '../ui/MetaLine';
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
  const language = useFeatures().subtitleLanguage.name;
  const { season, episodes, release, releaseCount, joined } = download;
  const [episodesOpen, setEpisodesOpen] = useState(false);
  const episodeListId = useId();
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

  const button = ({ label, icon: Icon, onSelect }: MenuAction, look: string) => (
    <button
      onClick={onSelect}
      className={`inline-flex h-9 flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl px-3 text-xs font-semibold ${look}`}
    >
      <Icon className="h-3.5 w-3.5" />
      {label}
    </button>
  );
  const buttons = (className: string) =>
    main && (
      <div className={`gap-2 ${className}`}>
        {button(main, 'bg-accent text-accent-fg')}
        {second && button(second, 'glass-pill text-zinc-200 transition-colors hover:text-white')}
      </div>
    );

  return (
    <article
      aria-label={[download.title, ...part].join(', ')}
      className="glass-panel relative flex flex-col gap-3 rounded-2xl p-3.5 has-[:focus-visible]:z-10 sm:flex-row sm:gap-4 sm:p-4"
    >
      {onOpen && (
        <button
          onClick={() => onOpen(download)}
          aria-label={`Open ${download.title}`}
          className="hidden h-24 w-16 shrink-0 overflow-hidden rounded-xl border border-white/10 bg-zinc-900 transition-colors hover:border-white/25 sm:block"
        >
          <MediaImage src={download.poster} />
        </button>
      )}

      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-3">
          {onOpen && (
            <button
              onClick={() => onOpen(download)}
              aria-label={`Open ${download.title}`}
              className="h-18 w-12 shrink-0 overflow-hidden rounded-lg border border-white/10 bg-zinc-900 transition-colors hover:border-white/25 sm:hidden"
            >
              <MediaImage src={download.poster} />
            </button>
          )}
          <div className="min-w-0 flex-1">
            {onOpen && (
              <button
                onClick={() => onOpen(download)}
                className="block max-w-full truncate text-left font-display text-base font-bold text-white hover:underline"
              >
                {download.title}
              </button>
            )}
            <MetaLine tight className="h-4 text-xs text-zinc-400">
              {part}
            </MetaLine>
            <div
              role="status"
              className={`mt-0.5 flex items-center gap-2 text-sm font-semibold ${
                isProblem ? 'text-amber-200' : 'text-white'
              }`}
            >
              {isProblem ? (
                <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-400" />
              ) : (
                running && (
                  <span className="bg-accent h-2 w-2 shrink-0 animate-pulse rounded-full" />
                )
              )}
              <span>{describeStep(download, language)}</span>
              {progressPct !== undefined && (
                <span className="font-medium tabular-nums text-zinc-400">{progressPct}%</span>
              )}
            </div>
            {release && (
              <p title={release.title} className="mt-1 flex gap-x-2 text-[11px] text-zinc-400">
                <span className="truncate font-mono">{release.title}</span>
                {releaseCount > 1 && (
                  <span className="shrink-0 text-zinc-500">
                    and {releaseCount - 1} more {releaseCount === 2 ? 'release' : 'releases'}
                  </span>
                )}
              </p>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {buttons('hidden sm:flex')}
            <ActionMenu ariaLabel={`More actions for ${download.title}`} actions={menu} />
          </div>
        </div>

        {download.missing && season !== null && (
          <p className="mt-1.5 text-xs leading-relaxed text-amber-200">
            {describeEpisodes(download.missing, season, joined)}{' '}
            {download.missing.length === 1 ? 'was' : 'were'} not in the release
          </p>
        )}

        {download.reason && (
          <p className="mt-1.5 text-xs leading-relaxed text-zinc-300">{download.reason}</p>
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

        {buttons('mt-3 flex sm:hidden')}

        {numbers.length > 0 && (
          <MetaLine tight className="mt-2 text-[11px] tabular-nums text-zinc-400">
            {numbers}
          </MetaLine>
        )}

        {showEpisodeDetails && (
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
                {episodesOpen ? (
                  <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                )}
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
        )}
      </div>
    </article>
  );
}
