import { Download, Loader2, Subtitles } from 'lucide-react';
import type {
  ManualSubtitleResult,
  SeriesSubtitleState,
  SeriesSubtitleTrack,
} from '../../api/subtitlesApi';
import { countOf } from '../../utils/anilist';
import { nameLanguage } from '../../utils/subtitles';
import { MetaLine } from '../ui/MetaLine';
import { SelectMenu } from '../ui/SelectMenu';

function TriStateToggle({
  state,
  disabled,
  onClick,
  ariaLabel,
  title,
}: {
  state: 'on' | 'mixed' | 'off';
  disabled?: boolean;
  onClick: () => void;
  ariaLabel: string;
  title?: string;
}) {
  const trackTone = state === 'on' ? 'bg-accent' : state === 'mixed' ? 'bg-accent/45' : 'bg-white/15';
  const knobTone =
    state === 'on'
      ? 'translate-x-4 bg-black'
      : state === 'mixed'
        ? 'translate-x-2 bg-white'
        : 'translate-x-0 bg-zinc-400';
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={state === 'mixed' ? 'mixed' : state === 'on'}
      aria-label={ariaLabel}
      title={title}
      disabled={disabled}
      onClick={onClick}
      className={`h-6 w-10 shrink-0 rounded-full p-0.5 transition-colors disabled:opacity-50 ${trackTone}`}
    >
      <div className={`h-5 w-5 rounded-full transition-transform ${knobTone}`} />
    </button>
  );
}

function SubtitleCandidateRow({
  candidate,
  downloadingId,
  onDownload,
}: {
  candidate: ManualSubtitleResult;
  downloadingId: string | null;
  onDownload: (candidate: ManualSubtitleResult) => void;
}) {
  const isBusy = downloadingId === candidate.id;
  return (
    <div className="flex items-center justify-between gap-3 rounded-xl border border-white/[0.08] bg-white/[0.025] px-3.5 py-2.5">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="rounded-md bg-white/10 px-1.5 py-0.5 font-semibold tabular-nums text-white">
            {candidate.score}% Match
          </span>
          <span className="font-medium text-zinc-200">{nameLanguage(candidate.language)}</span>
          <span className="text-zinc-400">{candidate.provider}</span>
          {candidate.hi && <span className="rounded bg-white/[0.07] px-1.5 py-0.5 text-[10px] text-zinc-300">SDH</span>}
          {candidate.forced && <span className="rounded bg-white/[0.07] px-1.5 py-0.5 text-[10px] text-zinc-300">Foreign Lines Only</span>}
          {candidate.uploader && <span className="truncate text-[11px] text-zinc-500">{candidate.uploader}</span>}
        </div>
        <p title={candidate.releaseInfo} className="mt-1 truncate font-mono text-[11px] text-zinc-400">
          {candidate.releaseInfo?.replaceAll(' · ', ', ')}
        </p>
      </div>
      <button
        type="button"
        disabled={Boolean(downloadingId) || candidate.wrong}
        onClick={() => onDownload(candidate)}
        className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.05] px-3 text-xs font-medium text-zinc-100 transition-colors hover:border-white/25 hover:bg-white/10 disabled:opacity-50"
      >
        {isBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : !candidate.wrong && <Download className="h-3.5 w-3.5" />}
        {isBusy ? 'Checking...' : candidate.wrong ? 'Does Not Fit' : 'Download'}
      </button>
    </div>
  );
}

function SeriesSubtitleTrackRow({
  track,
  totalEpisodes,
  togglingSignature,
  onToggle,
}: {
  track: SeriesSubtitleTrack;
  totalEpisodes: number;
  togglingSignature: string | null;
  onToggle: (track: SeriesSubtitleTrack) => void;
}) {
  const allHidden = track.episodeCount > 0 && track.hiddenCount === track.episodeCount;
  const allVisible = track.hiddenCount === 0;
  const toggleState: 'on' | 'mixed' | 'off' = allVisible ? 'on' : allHidden ? 'off' : 'mixed';
  const variantTooltip = track.variantLabels.length > 0 ? track.variantLabels.join('\n') : undefined;
  return (
    <div className="flex items-center justify-between gap-3 px-3.5 py-2.5">
      <div className="min-w-0 flex-1" title={variantTooltip}>
        <div className={`truncate text-xs font-medium ${allHidden ? 'text-zinc-500' : 'text-zinc-100'}`}>
          {track.label}
        </div>
        <MetaLine tight className="mt-1 h-4 text-[11px] leading-4 text-zinc-500">
          <span className="tabular-nums">{track.episodeCount} / {totalEpisodes} Episodes</span>
          {toggleState === 'mixed' && <span className="tabular-nums">{track.episodeCount - track.hiddenCount} Shown</span>}
          <span>{track.isExternal ? 'Downloaded' : 'In the Video'}</span>
          {allHidden && <span>Hidden</span>}
        </MetaLine>
      </div>
      <div className="flex shrink-0 items-center gap-2.5">
        {togglingSignature === track.signature && <Loader2 className="h-3.5 w-3.5 animate-spin text-zinc-400" />}
        <TriStateToggle
          state={toggleState}
          disabled={Boolean(togglingSignature)}
          onClick={() => onToggle(track)}
          ariaLabel={`${allVisible ? 'Hide' : 'Show'} ${track.label} on ${countOf(track.episodeCount, 'Episode')}`}
          title={`${allVisible ? 'Hide' : 'Show'} on ${countOf(track.episodeCount, 'Episode')}`}
        />
      </div>
    </div>
  );
}

/** Renders manual subtitle search results directly so alert nodes stay visible to shallow tree walks. */
export function renderAvailableSubtitlesSection(args: {
  searching: boolean;
  searchError: string | null;
  languages: string[];
  languageFilter: string;
  filteredResults: ManualSubtitleResult[];
  downloadingId: string | null;
  onLanguageChange: (lang: string) => void;
  onDownload: (candidate: ManualSubtitleResult) => void;
}) {
  return (
    <section className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-xs font-semibold text-zinc-300">
          Available Subtitles {!args.searching && `(${args.filteredResults.length})`}
        </h3>
        {args.languages.length > 1 && (
          <SelectMenu
            ariaLabel="Filter subtitle language"
            value={args.languageFilter}
            options={[{ value: 'all', label: 'All Languages' }, ...args.languages.map((lang) => ({ value: lang, label: nameLanguage(lang) }))]}
            onChange={args.onLanguageChange}
          />
        )}
      </div>
      {args.searchError && (
        <p role="alert" className="rounded-xl border border-amber-400/25 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
          {args.searchError}
        </p>
      )}
      {args.searching ? (
        <div className="flex items-center justify-center gap-2 py-10 text-xs text-zinc-400">
          <Loader2 className="h-4 w-4 animate-spin" />
          Searching...
        </div>
      ) : args.filteredResults.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-1.5 rounded-xl border border-white/[0.07] bg-white/[0.02] py-10 text-center text-zinc-400">
          <Subtitles className="h-6 w-6 text-zinc-600" />
          <p className="text-xs font-medium text-zinc-300">No subtitles found</p>
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          {args.filteredResults.map((cand) => (
            <SubtitleCandidateRow key={cand.id} candidate={cand} downloadingId={args.downloadingId} onDownload={args.onDownload} />
          ))}
        </div>
      )}
    </section>
  );
}

/** Renders aggregated subtitle visibility controls for a season or whole series. */
export function renderSeriesSubtitlesSection(args: {
  seriesState: SeriesSubtitleState | null;
  loadingSeriesState: boolean;
  togglingSignature: string | null;
  onToggle: (track: SeriesSubtitleTrack) => void;
}) {
  return (
    <section className="space-y-2.5">
      <h3 className="h-4 text-xs font-semibold tabular-nums text-zinc-300">
        {args.seriesState && !args.loadingSeriesState && countOf(args.seriesState.totalEpisodes, 'Episode')}
      </h3>
      {args.loadingSeriesState ? (
        <div className="flex items-center gap-2 rounded-xl border border-white/[0.07] bg-white/[0.02] px-3.5 py-3 text-xs text-zinc-400">
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
          Loading subtitles...
        </div>
      ) : !args.seriesState || args.seriesState.tracks.length === 0 ? (
        <p className="rounded-xl border border-white/[0.07] bg-white/[0.02] px-3.5 py-3 text-xs text-zinc-500">
          No subtitles installed
        </p>
      ) : (
        <div className="flex flex-col divide-y divide-white/[0.06] rounded-xl border border-white/[0.08] bg-white/[0.02]">
          {args.seriesState.tracks.map((track) => (
            <SeriesSubtitleTrackRow
              key={track.signature}
              track={track}
              totalEpisodes={args.seriesState!.totalEpisodes}
              togglingSignature={args.togglingSignature}
              onToggle={args.onToggle}
            />
          ))}
        </div>
      )}
    </section>
  );
}
