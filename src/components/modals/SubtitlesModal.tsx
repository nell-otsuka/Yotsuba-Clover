import { useFeatures } from '../../hooks/useFeatures';
import { useSubtitlesModalState } from '../../hooks/useSubtitlesModalState';
import type { SubtitlesModalRequestData } from '../../hooks/useSubtitlesModalState';
import type { MediaItem } from '../../types';
import type { ConfirmRequest } from './ConfirmDialog';
import { MediaPickerHeader } from './MediaPickerModalFrame';
import { PickerRequestModal, useStickyModalRequest } from './PickerRequestModal';
import {
  renderAvailableSubtitlesSection,
  renderSeriesSubtitlesSection,
} from './SubtitlesListSections';
import {
  renderInstalledSubtitlesSection,
  renderSubtitlePickers,
  renderSubtitleProvidersRow,
  renderSubtitleScopeTabs,
} from './SubtitlesModalParts';

export type SubtitlesModalRequest = SubtitlesModalRequestData;

interface SubtitlesModalProps {
  request: SubtitlesModalRequest | null;
  onClose: () => void;
  onChanged?: (jellyfinItemId: string) => void;
  onAskConfirm: (request: ConfirmRequest) => void;
  /** Something went wrong after this was closed. */
  onFailed: (item: MediaItem, reason: string) => void;
}

export function SubtitlesModal({
  request,
  onClose,
  onChanged,
  onAskConfirm,
  onFailed,
}: SubtitlesModalProps) {
  const { shown, mounted, closing } = useStickyModalRequest(request);
  if (!shown) return null;
  const managerKey = `${shown.item.id}:${shown.season ?? ''}:${shown.episode ?? ''}`;

  return (
    <PickerRequestModal
      mounted={mounted}
      closing={closing}
      onClose={onClose}
      ariaLabelledBy="subtitles-modal-title"
    >
      <SubtitlesManager
        key={managerKey}
        request={shown}
        onClose={onClose}
        onChanged={onChanged}
        onAskConfirm={onAskConfirm}
        onFailed={onFailed}
      />
    </PickerRequestModal>
  );
}

function SubtitlesManager({
  request,
  onClose,
  onChanged,
  onAskConfirm,
  onFailed,
}: Omit<SubtitlesModalProps, 'request'> & { request: SubtitlesModalRequest }) {
  const { item } = request;
  const { subtitleSearch } = useFeatures();
  const state = useSubtitlesModalState({ request, subtitleSearch, onChanged, onFailed });

  const showSeasonPicker =
    !state.isMovie && state.seasons.length > 1 && state.season !== undefined && state.scope !== 'all';
  const showEpisodePicker =
    !state.isMovie &&
    state.downloadedEpisodes.length > 0 &&
    state.episode !== undefined &&
    state.scope === 'episode';
  const showPickers = showSeasonPicker || showEpisodePicker;

  const pickers = showPickers
    ? renderSubtitlePickers({
        item,
        seasons: state.seasons,
        downloadedEpisodes: state.downloadedEpisodes,
        season: state.season,
        episode: state.episode,
        showSeasonPicker,
        showEpisodePicker,
        onSelectSeason: state.setSeason,
        onSelectEpisode: state.setEpisode,
      })
    : null;

  return (
    <>
      <MediaPickerHeader
        item={item}
        titleId="subtitles-modal-title"
        subtitle={<p className="text-xs text-zinc-400">Manage Subtitles</p>}
        desktopControls={
          pickers && <div className="hidden shrink-0 items-center gap-3 sm:flex">{pickers}</div>
        }
        mobileControls={
          pickers && <div className="mt-3 grid auto-cols-fr grid-flow-col gap-2 sm:hidden">{pickers}</div>
        }
        onClose={onClose}
      >
        {state.canBatchScope &&
          renderSubtitleScopeTabs({
            scopeTabs: state.scopeTabs,
            scope: state.scope,
            tabRefs: state.tabRefs,
            onSelectScope: state.setScope,
            onKeyDown: state.handleTabKeyDown,
          })}
      </MediaPickerHeader>

      <div
        id="subtitles-scope-panel"
        role={state.canBatchScope ? 'tabpanel' : undefined}
        aria-labelledby={state.canBatchScope ? `subtitles-tab-${state.scope}` : undefined}
        className="min-h-0 flex-1 space-y-5 overflow-y-auto p-4 sm:p-5 pointer-fine:sm:pr-3.5 [scrollbar-gutter:stable]"
      >
        {state.error && (
          <p
            role="alert"
            className="rounded-xl border border-amber-400/25 bg-amber-500/10 px-3 py-2 text-xs text-amber-200"
          >
            {state.error}
          </p>
        )}

        {state.scope === 'episode' ? (
          <>
            {subtitleSearch &&
              renderSubtitleProvidersRow({
                providers: state.providers,
                searching: state.searching,
                onSearchAgain: () => void state.runSearch(),
              })}
            {renderInstalledSubtitlesSection({
              loadingState: state.loadingState,
              tracks: state.tracks,
              subtitleSearch,
              deletingKey: state.deletingKey,
              onAskConfirm,
              onDelete: (track) => void state.handleDeleteTrack(track),
              onToggle: (track, enabled) => void state.handleToggleTrack(track, enabled),
            })}
            {subtitleSearch &&
              !state.loadingState &&
              renderAvailableSubtitlesSection({
                searching: state.searching,
                searchError: state.searchError,
                languages: state.languages,
                languageFilter: state.languageFilter,
                filteredResults: state.filteredResults,
                downloadingId: state.downloadingId,
                onLanguageChange: state.setLanguageFilter,
                onDownload: (cand) => void state.handleDownload(cand),
              })}
          </>
        ) : (
          renderSeriesSubtitlesSection({
            seriesState: state.seriesState,
            loadingSeriesState: state.loadingSeriesState,
            togglingSignature: state.togglingSignature,
            onToggle: (track) => void state.handleToggleSeriesTrack(track),
          })
        )}
      </div>
    </>
  );
}
