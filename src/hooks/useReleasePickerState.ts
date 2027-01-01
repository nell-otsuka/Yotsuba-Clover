import { useState } from 'react';
import type { Download, MediaItem, SeasonChoice } from '../types';
import {
  isEpisodeDownloading,
  isReplacingRelease,
  isSameTitle,
  listSeasonDownloads,
  nameSeason,
} from '../utils/downloads';
import {
  formatSeason,
  isExtraSpecial,
  isMovieFormat,
  isSpecialSeason,
  localTodayIso,
  shownNumber,
} from '../utils/format';
import {
  filterChoices,
  findBestChoice,
  listChoices,
  listChosen,
} from '../utils/releaseChoices';
import type { ReleaseChoice, ReleasePick } from '../utils/releaseChoices';
import { getInstalledSizeGB, holdsEpisode, NO_FILTERS } from '../utils/releases';
import {
  describeInstalled,
  findNextSeason,
  groupEpisodesBySeason,
  listAiredEpisodes,
  listMissing,
  listOutSpecials,
} from '../utils/seasons';
import type { SeasonGroup } from '../utils/seasons';
import { useReleaseSearch } from './useReleaseSearch';

export interface ReleasePickerRequestData {
  item: MediaItem;
  /** Without one, the first season that is not complete is shown. */
  season?: number | 'all';
  /** Without one, everything that is missing of the season is shown. */
  episode?: number;
  /** This download goes for the new release, so its episodes are picked again. */
  instead?: Download;
}

function getInitialSeason(item: MediaItem, seasons: SeasonGroup[], requested?: number | 'all'): SeasonChoice {
  if (isMovieFormat(item.format)) return null;
  const valid =
    (requested === 'all' && !item.entryId) || seasons.some((s) => s.seasonNum === requested) ? requested : undefined;
  return valid ?? findNextSeason(seasons, undefined, item.joined) ?? seasons[0]?.seasonNum ?? 1;
}

function computeSeasonSelection(
  item: MediaItem,
  group: SeasonGroup | undefined,
  season: SeasonChoice,
  running: Download[],
  chosenEpisode: number | null,
  instead?: Download
) {
  const isSeasonZero = season === 0;
  const isSpecials = typeof season === 'number' && isSpecialSeason(item, season);
  const today = localTodayIso();
  const aired = group && (isSeasonZero ? listOutSpecials : listAiredEpisodes)(group, today);
  const isAiring = Boolean(aired) && !isSeasonZero;
  const out = group ? (aired ?? group.episodes) : [];
  const outNumbers = out.map((e) => e.number);
  const missing = listMissing(out, (n) => isEpisodeDownloading(running, n));
  const episode =
    outNumbers.length === 1
      ? outNumbers[0]
      : chosenEpisode !== null && outNumbers.includes(chosenEpisode)
        ? chosenEpisode
        : null;
  const again =
    instead && instead.season === season && !instead.alsoSeasons
      ? outNumbers.filter((n) => instead.episodes.some((e) => e.number === n))
      : [];
  const wanted = resolveWantedEpisodes(episode, again, missing, outNumbers);
  return { isSeasonZero, isSpecials, isAiring, out, outNumbers, episode, again, wanted };
}

function resolveWantedEpisodes(
  episode: number | null,
  again: number[],
  missing: number[],
  outNumbers: number[]
): number[] | null {
  if (episode !== null) return [episode];
  if (again.length > 0) return again;
  if (outNumbers.length === 0) return null;
  return missing.length > 0 ? missing : outNumbers;
}

function buildPickerOptions(
  item: MediaItem,
  seasons: SeasonGroup[],
  out: SeasonGroup['episodes'],
  isSpecials: boolean,
  isAiring: boolean
) {
  const seasonOptions = [
    // The other seasons belong to other cards
    ...(item.entryId ? [] : [{ value: 'all', label: 'All Seasons' }]),
    ...seasons.map((s) => {
      const base =
        s.seasonNum === 0 && item.joined?.[0]
          ? nameSeason(item, 0)
          : `${formatSeason(s.seasonNum)}${item.joined?.[s.seasonNum] ? `, ${nameSeason(item, s.seasonNum)}` : ''}`;
      return { value: String(s.seasonNum), label: `${base}${describeInstalled(s)}` };
    }),
  ];
  const episodeOptions = [
    { value: 'all', label: isAiring || isSpecials ? 'All Available' : 'All Episodes' },
    ...out.map((e) => ({
      value: String(e.number),
      label: isExtraSpecial(item, e.season ?? 1, e.number)
        ? `${e.number}. ${e.title}`
        : `Episode ${shownNumber(item, e.number, e.season)}`,
    })),
  ];
  return { seasonOptions, episodeOptions };
}

function buildChoicePredicates(
  item: MediaItem,
  season: SeasonChoice,
  running: Download[],
  runningIds: string[],
  outNumbers: number[]
) {
  return {
    isComing: (choice: ReleaseChoice) => {
      const episodes = listChosen(choice);
      return (
        runningIds.includes(choice.id) &&
        (!episodes || episodes.every((n) => isEpisodeDownloading(running, n)))
      );
    },
    isReplacing: (choice: ReleaseChoice) => isReplacingRelease(item, season, listChosen(choice)),
    canChoose: ({ picks }: ReleaseChoice) =>
      typeof season === 'number' &&
      (picks.length > 1 || outNumbers.filter((n) => holdsEpisode(picks[0].release, n)).length > 1),
  };
}

interface ReleaseChoiceContext {
  item: MediaItem;
  season: SeasonChoice;
  instead?: Download;
  freeGB: number | null;
  releases: Parameters<typeof listChoices>[0];
  selection: ReturnType<typeof computeSeasonSelection>;
}

function buildReleaseChoiceSummary({ item, season, instead, freeGB, releases, selection }: ReleaseChoiceContext) {
  const { isAiring, outNumbers, episode, again, wanted } = selection;
  const isReplacingTarget =
    season === null
      ? item.libraryStatus === 'ready'
      : isReplacingRelease(item, season, episode !== null ? [episode] : null);
  const installedGB = isReplacingTarget ? getInstalledSizeGB(item, season) : null;
  const choices = listChoices(releases, {
    season,
    wanted,
    isEverything: !isAiring && wanted?.length === outNumbers.length,
    freeGB,
    measureOld: (episodes) =>
      (getInstalledSizeGB(item, season, episodes) ?? 0) +
      (again.length > 0 || season === null ? (instead?.sizeGB ?? 0) : 0),
  });
  return { isReplacingTarget, installedGB, choices, best: findBestChoice(choices) };
}

interface UseReleasePickerStateArgs {
  request: ReleasePickerRequestData;
  downloads: Download[];
  freeGB: number | null;
  onPick: (item: MediaItem, season: SeasonChoice, picks: ReleasePick[]) => void;
}

/** Manages season/episode filters, release search results, and choice helpers for ReleasePickerModal. */
export function useReleasePickerState({
  request: { item, season: requestedSeason, episode: requestedEpisode, instead },
  downloads,
  freeGB,
  onPick,
}: UseReleasePickerStateArgs) {
  const seasons = groupEpisodesBySeason(item.episodes?.filter((ep) => !ep.unlisted));
  const [season, setSeason] = useState<SeasonChoice>(() =>
    getInitialSeason(item, seasons, requestedSeason)
  );
  const [chosenEpisode, setChosenEpisode] = useState<number | null>(requestedEpisode ?? null);
  const [filters, setFilters] = useState(NO_FILTERS);
  const [opened, setOpened] = useState<ReleaseChoice | null>(null);

  const running = listSeasonDownloads(
    downloads.filter((d) => isSameTitle(d, item) && d.id !== instead?.id),
    season
  );
  const runningIds = running.flatMap((d) => d.torrentHashes);
  const selection = computeSeasonSelection(
    item,
    seasons.find((s) => s.seasonNum === season),
    season,
    running,
    chosenEpisode,
    instead
  );
  const { isSeasonZero, isSpecials, isAiring, out, outNumbers, episode } = selection;
  const searchEpisodes = isSeasonZero ? (episode !== null ? [episode] : outNumbers) : undefined;
  const { releases, isSearching, needsSubtitles, error, ...search } = useReleaseSearch(
    item,
    season,
    searchEpisodes
  );
  const summary = buildReleaseChoiceSummary({ item, season, instead, freeGB, releases, selection });
  const options = buildPickerOptions(item, seasons, out, isSpecials, isAiring);
  const predicates = buildChoicePredicates(item, season, running, runningIds, outNumbers);

  return {
    seasons, season, episode, isSpecials,
    showsEpisodes: outNumbers.length > 1,
    canChooseEpisodes: typeof season === 'number' && outNumbers.length > 1 && episode === null,
    seasonLabel:
      typeof season === 'number'
        ? season === 0 && item.joined?.[0]
          ? nameSeason(item, 0)
          : formatSeason(season)
        : undefined,
    ...options,
    changeSeason: (value: string) => { setSeason(value === 'all' ? value : Number(value)); setChosenEpisode(null); },
    changeEpisode: (value: string) => setChosenEpisode(value === 'all' ? null : Number(value)),
    filters, setFilters, opened, setOpened, running,
    isSearching, needsSubtitles, error, search,
    ...summary,
    rows: filterChoices(summary.choices, filters),
    ...predicates,
    pick: (choice: ReleaseChoice) => onPick(item, season, choice.picks),
  };
}
