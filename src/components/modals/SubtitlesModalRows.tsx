import { Download, Loader2, Trash2 } from 'lucide-react';
import type {
  ManagedSubtitleTrack,
  ManualSubtitleResult,
  SeriesSubtitleTrack,
} from '../../api/subtitlesApi';
import { countOf } from '../../utils/anilist';
import { deleteSubtitleRequest } from '../../utils/confirmations';
import { nameLanguage } from '../../utils/subtitles';
import { MetaLine } from '../ui/MetaLine';
import { ToggleSwitch } from '../ui/ToggleSwitch';
import type { ConfirmRequest } from './ConfirmDialog';

const FIT_LABELS: Partial<Record<NonNullable<ManagedSubtitleTrack['fit']>, string>> = {
  fits: 'In Sync',
  fixed: 'Timing Fixed',
  wrong: 'Does Not Fit',
};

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

export function SubtitleCandidateRow({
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

export function SeriesSubtitleTrackRow({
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

export function SubtitleTrackRow({
  track,
  subtitleSearch,
  deleting,
  onAskConfirm,
  onDelete,
  onToggle,
}: {
  track: ManagedSubtitleTrack;
  subtitleSearch: boolean;
  deleting: boolean;
  onAskConfirm: (request: ConfirmRequest) => void;
  onDelete: (track: ManagedSubtitleTrack) => void;
  onToggle: (track: ManagedSubtitleTrack, enabled: boolean) => void;
}) {
  const isMuted = track.hidden || track.fit === 'wrong';
  const fitLabel = track.fit ? FIT_LABELS[track.fit] : undefined;
  return (
    <div className="flex items-center justify-between gap-3 px-3.5 py-2.5">
      <div className="min-w-0 flex-1">
        <div className={`truncate text-xs font-medium ${isMuted ? 'text-zinc-500' : 'text-zinc-100'}`}>
          {track.label}
        </div>
        <MetaLine tight className="mt-1 h-4 text-[11px] leading-4 text-zinc-500">
          <span>{track.isExternal ? 'Downloaded' : 'In the Video'}</span>
          {track.hidden && track.fit !== 'wrong' && <span>Hidden</span>}
          {fitLabel && <span>{fitLabel}</span>}
        </MetaLine>
      </div>
      <div className="flex shrink-0 items-center gap-2.5">
        {subtitleSearch && track.isExternal && track.path && (
          <button
            type="button"
            disabled={deleting}
            onClick={() => onAskConfirm(deleteSubtitleRequest(track.label, () => onDelete(track)))}
            title="Delete Subtitle"
            aria-label={`Delete ${track.label}`}
            className="flex h-7 w-7 items-center justify-center rounded-lg border border-white/10 bg-white/[0.03] text-red-300 transition-colors hover:border-red-400/30 hover:bg-red-500/15 disabled:opacity-50"
          >
            {deleting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
          </button>
        )}
        <span className="flex" title={isMuted ? 'Hidden in Player' : 'Shown in Player'}>
          <ToggleSwitch
            checked={!isMuted}
            disabled={track.fit === 'wrong'}
            onChange={(enabled) => onToggle(track, enabled)}
            ariaLabel={`${track.hidden ? 'Show' : 'Hide'} ${track.label}`}
          />
        </span>
      </div>
    </div>
  );
}
