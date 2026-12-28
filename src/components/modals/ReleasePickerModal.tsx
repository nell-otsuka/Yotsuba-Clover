import { RefreshCw } from 'lucide-react';
import { useReleasePickerState } from '../../hooks/useReleasePickerState';
import type { ReleasePickerRequestData } from '../../hooks/useReleasePickerState';
import type { Download, MediaItem, SeasonChoice } from '../../types';
import { formatGB } from '../../utils/downloads';
import type { ReleasePick } from '../../utils/releaseChoices';
import { formatInstalledSize } from '../../utils/releases';
import { EpisodeChooser } from '../releases/EpisodeChooser';
import { MetaLine } from '../ui/MetaLine';
import { MediaPickerHeader } from './MediaPickerModalFrame';
import { PickerRequestModal, useStickyModalRequest } from './PickerRequestModal';
import {
  ReleasePickerResults,
  ReleasePickerSelectors,
  ReleasePickerStatusRow,
} from './ReleasePickerParts';

export type ReleasePickerRequest = ReleasePickerRequestData;

interface PickerProps {
  downloads: Download[];
  freeGB: number | null;
  onClose: () => void;
  onPick: (item: MediaItem, season: SeasonChoice, picks: ReleasePick[]) => void;
}

interface ReleasePickerModalProps extends PickerProps {
  request: ReleasePickerRequest | null;
}

export function ReleasePickerModal({ request, ...props }: ReleasePickerModalProps) {
  const { shown, mounted, closing } = useStickyModalRequest(request);
  if (!shown) return null;
  const pickerKey = `${shown.item.id}:${shown.season ?? 'default'}:${shown.episode ?? ''}`;

  return (
    <PickerRequestModal
      mounted={mounted}
      closing={closing}
      onClose={props.onClose}
      ariaLabelledBy="release-picker-title"
    >
      <ReleasePicker key={pickerKey} {...props} request={shown} />
    </PickerRequestModal>
  );
}

function ReleasePicker({
  request,
  downloads,
  freeGB,
  onClose,
  onPick,
}: PickerProps & { request: ReleasePickerRequest }) {
  const { item } = request;
  const picker = useReleasePickerState({ request, downloads, freeGB, onPick });
  const showSeasons = picker.seasons.length > 1;
  const selectorProps = {
    showSeasons,
    showEpisodes: picker.showsEpisodes,
    season: picker.season,
    seasonLabel: picker.seasonLabel,
    seasonOptions: picker.seasonOptions,
    episode: picker.episode,
    isSpecials: picker.isSpecials,
    episodeOptions: picker.episodeOptions,
    onChangeSeason: picker.changeSeason,
    onChangeEpisode: picker.changeEpisode,
  };

  return (
    <>
      <MediaPickerHeader
        item={item}
        titleId="release-picker-title"
        onClose={onClose}
        subtitle={
          <div className="mt-0.5 flex gap-x-2.5 text-xs text-zinc-400 max-sm:flex-col">
            <span className="shrink-0">Pick Release</span>
            <MetaLine tight className="h-4 tabular-nums">
              {picker.isReplacingTarget && (
                <span className="text-zinc-200">{formatInstalledSize(picker.installedGB)}</span>
              )}
              {freeGB !== null && `${formatGB(freeGB)} Free`}
            </MetaLine>
          </div>
        }
        desktopControls={
          <div
            className={`hidden min-w-0 items-center gap-2 [&>div]:max-w-44 ${picker.opened ? '' : 'sm:flex'}`}
          >
            <ReleasePickerSelectors {...selectorProps} />
          </div>
        }
        mobileAction={
          <button
            type="button"
            onClick={picker.search.searchAgain}
            disabled={picker.isSearching}
            hidden={Boolean(picker.opened)}
            aria-label="Search Again"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/[0.04] text-zinc-400 transition-colors hover:text-white sm:hidden"
          >
            <RefreshCw className={`h-4 w-4 ${picker.isSearching ? 'animate-spin' : ''}`} />
          </button>
        }
        mobileControls={
          !picker.opened && (showSeasons || picker.showsEpisodes) ? (
            <div
              className={`mt-3 grid gap-2 sm:hidden ${showSeasons && picker.showsEpisodes ? 'grid-cols-2' : 'grid-cols-1'}`}
            >
              <ReleasePickerSelectors {...selectorProps} mobile />
            </div>
          ) : undefined
        }
      />

      {picker.opened && typeof picker.season === 'number' && (
        <EpisodeChooser
          key={picker.opened.id}
          item={item}
          season={picker.season}
          choice={picker.opened}
          running={picker.running}
          freeGB={freeGB}
          onBack={() => picker.setOpened(null)}
          onPick={(picks) => onPick(item, picker.season, picks)}
        />
      )}

      {/* Everything below the header scrolls together so providers and best choice never eat the viewport */}
      <div
        hidden={Boolean(picker.opened)}
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain [scrollbar-gutter:stable] px-4 py-3 sm:px-5 pointer-fine:sm:pr-3.5"
      >
        <div className="flex flex-col gap-3">
          <ReleasePickerStatusRow
            sites={picker.search.sites}
            isSearching={picker.isSearching}
            canShowNow={picker.search.canShowNow}
            elapsedSeconds={picker.search.elapsedSeconds}
            onShowResultsNow={picker.search.showResultsNow}
            onSearchAgain={picker.search.searchAgain}
          />
          <ReleasePickerResults item={item} picker={picker} />
        </div>
      </div>
    </>
  );
}
