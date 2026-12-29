import type { MediaItem, Trailer } from '../../types';
import { isOpen } from '../../utils/downloads';
import { isMovieFormat, shownSeason } from '../../utils/format';
import { toSeasonItem } from '../../utils/seasonItem';
import type { SeasonGroup } from '../../utils/seasons';
import {
  groupEpisodesBySeason,
  groupForDisplay,
  hasSeasonPages,
  isCounted,
  listDeletableSeasons,
  listSeen,
  pickDefaultSeason,
} from '../../utils/seasons';

export interface DetailSeasonContext {
  /** The seasons files and AniList go by. */
  realGroups: SeasonGroup[];
  seasonGroups: SeasonGroup[];
  isDivided: boolean;
  seasonGroup: SeasonGroup | undefined;
  pageSeason: number | undefined;
  /** The season to change or to play. Missing for all, also when they are one run. */
  ownSeason: number | undefined;
  /** What the page is about: the whole title, or one season in its form. */
  shown: MediaItem;
  showsAll: boolean;
  /** Set when the whole title is one season, with or without specials. */
  onlySeason: number | undefined;
  activeSeason: number;
  downloads: NonNullable<MediaItem['downloads']>;
  isMovie: boolean;
  isLoading: boolean;
  hasManySeasons: boolean;
  hasCards: boolean;
  deletableSeasons: SeasonGroup[];
}

function pickActiveSeason(
  item: MediaItem,
  seasonGroups: SeasonGroup[],
  pageSeason: number | undefined,
  onlySeason: number | undefined
): number {
  return pageSeason ?? onlySeason ?? item.resumeSeason ?? pickDefaultSeason(seasonGroups) ?? 1;
}

export function resolveDetailSeasonContext(
  item: MediaItem,
  season: number | 'all' | undefined
): DetailSeasonContext {
  const realGroups = groupEpisodesBySeason(item.episodes);
  const seasonGroups = groupForDisplay(item);
  // A card is one season, with its specials below
  const isDivided = !item.entryId && hasSeasonPages(seasonGroups);
  // An address from before the seasons were joined opens their list
  const openedSeason = typeof season === 'number' ? shownSeason(item, season) : undefined;
  const seasonGroup = isDivided ? seasonGroups.find((g) => g.seasonNum === openedSeason) : undefined;
  const pageSeason = seasonGroup?.seasonNum;
  const ownSeason = item.joined && pageSeason ? undefined : pageSeason;
  const shown = seasonGroup ? toSeasonItem(item, seasonGroup) : item;
  const showsAll = isDivided && season === 'all';
  const regularSeasons = seasonGroups.filter((g) => g.seasonNum > 0);
  const onlySeason = regularSeasons.length === 1 ? regularSeasons[0].seasonNum : undefined;
  const activeSeason = pickActiveSeason(item, seasonGroups, pageSeason, onlySeason);
  const hasManySeasons = (item.seasonsCount ?? 1) > 1;
  const deletableSeasons = listDeletableSeasons(realGroups, item.downloads).filter(
    (g) => !isDivided || shownSeason(item, g.seasonNum) === pageSeason
  );

  return {
    realGroups,
    seasonGroups,
    isDivided,
    seasonGroup,
    pageSeason,
    ownSeason,
    shown,
    showsAll,
    onlySeason,
    activeSeason,
    downloads: shown.downloads?.filter(isOpen) ?? [],
    isMovie: isMovieFormat(item.format),
    isLoading: !item.isDetailLoaded && !item.episodes,
    hasManySeasons,
    hasCards: hasManySeasons || (!item.entryId && Boolean(item.hasSpecials)),
    deletableSeasons,
  };
}

export function computeDetailMarks(
  item: MediaItem,
  seasonGroup: SeasonGroup | undefined,
  isMovie: boolean
): { canMark: boolean; canUnmark: boolean } {
  if (isMovie) {
    return { canMark: !item.watched, canUnmark: Boolean(item.watched || item.resumeMinutes) };
  }
  const shownEpisodes = seasonGroup
    ? seasonGroup.episodes
    : (item.episodes ?? []).filter(isCounted);
  return {
    canMark: shownEpisodes.some((e) => e.downloaded && !e.watched),
    canUnmark: shownEpisodes.some((e) => e.downloaded && (e.watched || e.progressPct)),
  };
}

export function computeHasPlayableMedia(
  item: MediaItem,
  context: DetailSeasonContext
): boolean {
  if (context.isMovie) return true;
  // The list knows what is installed before the episodes are here
  if (context.seasonGroups.length > 0) {
    const groups = context.seasonGroup ? [context.seasonGroup] : context.seasonGroups;
    return groups.some((g) => g.downloadedCount > 0);
  }
  return Boolean(item.installedEpisodes);
}

export function filterDetailTrailers(
  item: MediaItem,
  allTrailers: Trailer[] | undefined,
  pageSeason: number | undefined
): Trailer[] | undefined {
  if (item.entryId) {
    return allTrailers
      ?.filter(({ season }) => season === undefined || item.joined?.[season])
      .map((t) => ({ ...t, season: undefined }));
  }
  if (item.joined) return allTrailers?.map((t) => ({ ...t, season: undefined }));
  if (pageSeason === undefined) return allTrailers;
  return allTrailers?.filter((t) => t.season === pageSeason);
}

export function hasSeenItemOrSeason(
  item: MediaItem,
  seasonGroups: SeasonGroup[],
  pageSeason: number | undefined
): boolean {
  const seenSeasons = listSeen(seasonGroups).seasons;
  if (pageSeason === undefined) return item.watched || seenSeasons.length > 0;
  return seenSeasons.includes(pageSeason);
}

export function resolveEpisodeWatchTarget(
  shown: MediaItem,
  seasonGroup: SeasonGroup | undefined,
  pageSeason: number
): { epNumber: number | undefined; startSeason: number } {
  const first = seasonGroup?.episodes.find((e) => e.downloaded);
  return {
    epNumber: shown.resumeEpisode ?? first?.number,
    startSeason: shown.resumeSeason ?? first?.season ?? pageSeason,
  };
}
