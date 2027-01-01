import { RefreshCw } from 'lucide-react';
import type { MediaItem, ReleaseSearchState, SeasonChoice } from '../../types';
import { nameSeason } from '../../utils/downloads';
import { isExtraSpecial, isSpecialSeason, shownNumber } from '../../utils/format';
import { describeMissingSpace, explainNoBest } from '../../utils/releaseChoices';
import type { ReleaseChoice } from '../../utils/releaseChoices';
import { NO_FILTERS } from '../../utils/releases';
import type { ReleaseFilters } from '../../utils/releases';
import { RecommendedRelease } from '../releases/RecommendedRelease';
import { ReleaseFilterBar } from '../releases/ReleaseFilterBar';
import { ReleaseRow } from '../releases/ReleaseRow';
import { ReleaseSkeleton } from '../releases/ReleaseSkeleton';
import { SearchSites } from '../releases/SearchSites';
import { SMALL_BUTTON_CLASS } from '../ui/buttonClasses';
import { SelectMenu } from '../ui/SelectMenu';
import type { SelectOption } from '../ui/SelectMenu';

type SearchSiteStatus = ReleaseSearchState['sites'][number];

function formatNoReleasesMessage(
  item: MediaItem,
  season: SeasonChoice,
  isSpecials: boolean,
  episode: number | null,
  sites: SearchSiteStatus[]
): string {
  if (sites.length > 0 && sites.every((s) => s.state === 'failed')) {
    return 'No site answered. Search again in a minute.';
  }
  if (season === 'all') return 'No release holds every season';
  if (season === null) return 'No release found for this movie';
  const isExtra =
    episode !== null
      ? isExtraSpecial(item, season, episode)
      : isSpecials || isSpecialSeason(item, season);
  if (isExtra) {
    return `No release found for ${episode === null ? 'these specials' : 'this special'}`;
  }
  if (episode === null) {
    return `No release found for ${item.joined?.[season] ? nameSeason(item, season) : `Season ${season}`}`;
  }
  return `No release found for Episode ${shownNumber(item, episode, season)}`;
}

export function ReleasePickerSelectors({
  showSeasons,
  showEpisodes,
  season,
  seasonLabel,
  seasonOptions,
  episode,
  isSpecials,
  episodeOptions,
  mobile,
  onChangeSeason,
  onChangeEpisode,
}: {
  showSeasons: boolean;
  showEpisodes: boolean;
  season: SeasonChoice;
  seasonLabel?: string;
  seasonOptions: SelectOption<string>[];
  episode: number | null;
  isSpecials: boolean;
  episodeOptions: SelectOption<string>[];
  mobile?: boolean;
  onChangeSeason: (value: string) => void;
  onChangeEpisode: (value: string) => void;
}) {
  if (!showSeasons && !showEpisodes) return null;
  return (
    <>
      {showSeasons && (
        <SelectMenu
          ariaLabel="Season"
          fullWidth={mobile}
          align={mobile ? 'left' : 'right'}
          value={String(season)}
          valueLabel={seasonLabel}
          options={seasonOptions}
          onChange={onChangeSeason}
        />
      )}
      {showEpisodes && (
        <SelectMenu
          ariaLabel={isSpecials ? 'Special' : 'Episode'}
          fullWidth={mobile}
          value={episode === null ? 'all' : String(episode)}
          options={episodeOptions}
          onChange={onChangeEpisode}
        />
      )}
    </>
  );
}

export function ReleasePickerStatusRow({
  sites,
  isSearching,
  canShowNow,
  elapsedSeconds,
  onShowResultsNow,
  onSearchAgain,
}: {
  sites: SearchSiteStatus[];
  isSearching: boolean;
  canShowNow: boolean;
  elapsedSeconds: number;
  onShowResultsNow: () => void;
  onSearchAgain: () => void;
}) {
  return (
    <div className="flex min-h-8 items-center justify-between gap-3">
      <SearchSites sites={sites} isSearching={isSearching} />
      {canShowNow ? (
        <button
          type="button"
          onClick={onShowResultsNow}
          className="glass-pill h-8 shrink-0 rounded-xl px-3 text-xs font-medium text-zinc-200"
        >
          Show Results
        </button>
      ) : isSearching ? (
        <span className="shrink-0 text-xs tabular-nums text-zinc-400">{elapsedSeconds} s</span>
      ) : (
        <button
          type="button"
          onClick={onSearchAgain}
          className="glass-pill hidden h-8 shrink-0 items-center gap-1.5 rounded-xl px-3 sm:inline-flex text-xs font-medium text-zinc-200"
        >
          <RefreshCw className="h-3 w-3" />
          Search Again
        </button>
      )}
    </div>
  );
}

interface ReleasePickerBodyProps {
  item: MediaItem;
  picker: {
    season: SeasonChoice;
    isSpecials: boolean;
    episode: number | null;
    canChooseEpisodes: boolean;
    isSearching: boolean;
    needsSubtitles: boolean;
    error: string | null;
    filters: ReleaseFilters;
    setFilters: (filters: ReleaseFilters) => void;
    choices: ReleaseChoice[];
    best: ReleaseChoice | undefined;
    rows: ReleaseChoice[];
    search: { sites: SearchSiteStatus[] };
    isComing: (choice: ReleaseChoice) => boolean;
    isReplacing: (choice: ReleaseChoice) => boolean;
    canChoose: (choice: ReleaseChoice) => boolean;
    setOpened: (choice: ReleaseChoice) => void;
    pick: (choice: ReleaseChoice) => void;
  };
}

export function ReleasePickerResults({ item, picker }: ReleasePickerBodyProps) {
  const {
    season,
    isSpecials,
    episode,
    canChooseEpisodes,
    isSearching,
    needsSubtitles,
    error,
    filters,
    setFilters,
    choices,
    best,
    rows,
    search,
    isComing,
    isReplacing,
    canChoose,
    setOpened,
    pick,
  } = picker;

  return (
    <>
      {!error && isSearching && <ReleaseSkeleton isBest hasEpisodes={canChooseEpisodes} />}
      {!isSearching && !error && choices.length > 0 && (
        <RecommendedRelease
          choice={best}
          joined={item.joined}
          season={season}
          needsSubtitles={needsSubtitles}
          isDownloading={best ? isComing(best) : false}
          isReplacing={best ? isReplacing(best) : false}
          note={describeMissingSpace(choices, best)}
          reason={explainNoBest(choices)}
          onChoose={best && canChoose(best) ? setOpened : undefined}
          onPick={pick}
        />
      )}

      <ReleaseFilterBar
        filters={filters}
        needsSubtitles={needsSubtitles}
        onChange={setFilters}
      />

      <p role="status" className="sr-only">
        {isSearching ? 'Searching' : `${choices.length} releases found`}
      </p>
      {error ? (
        <p
          role="alert"
          className="rounded-xl border border-amber-400/25 bg-amber-500/10 px-3 py-2 text-xs text-amber-200"
        >
          {error}
        </p>
      ) : isSearching ? (
        <div className="flex flex-col gap-2">
          {Array.from({ length: 5 }, (_, i) => (
            <ReleaseSkeleton key={i} hasEpisodes={canChooseEpisodes} />
          ))}
        </div>
      ) : rows.length > 0 ? (
        <ul className="flex flex-col gap-2" aria-label="Releases">
          {rows.map((choice) => (
            <li key={choice.id}>
              <ReleaseRow
                choice={choice}
                joined={item.joined}
                season={season}
                needsSubtitles={needsSubtitles}
                isDownloading={isComing(choice)}
                isReplacing={isReplacing(choice)}
                onChoose={canChoose(choice) ? setOpened : undefined}
                onPick={pick}
              />
            </li>
          ))}
        </ul>
      ) : choices.length > 0 ? (
        <div className="flex flex-col items-center gap-3 py-10">
          <p className="text-sm text-zinc-300">No release matches these filters</p>
          <button type="button" onClick={() => setFilters(NO_FILTERS)} className={SMALL_BUTTON_CLASS}>
            Reset Filters
          </button>
        </div>
      ) : (
        <p className="py-10 text-center text-sm text-zinc-300">
          {formatNoReleasesMessage(item, season, isSpecials, episode, search.sites)}
        </p>
      )}
    </>
  );
}
