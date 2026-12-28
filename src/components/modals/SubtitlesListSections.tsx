import { Loader2, Subtitles } from 'lucide-react';
import type {
  ManualSubtitleResult,
  SeriesSubtitleState,
  SeriesSubtitleTrack,
} from '../../api/subtitlesApi';
import { countOf } from '../../utils/anilist';
import { nameLanguage } from '../../utils/subtitles';
import { SelectMenu } from '../ui/SelectMenu';
import { SeriesSubtitleTrackRow, SubtitleCandidateRow } from './SubtitlesModalRows';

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
