import type { Download, EpisodeItem, MediaItem } from '../types';
import { listSeasonDownloads } from './downloads';
import { isMovieFormat, localTodayIso, shownSeason } from './format';
import { compareEpisodes, groupEpisodesBySeason, isCounted, isMissing, listRegular } from './seasonOrder';
import type { SeasonGroup } from './seasonOrder';

export {
  findNextInOrder,
  findNextUp,
  getAdjacentEpisodes,
  groupEpisodesBySeason,
  isCounted,
  isMissing,
  isOptionalRecap,
  orderByRelease,
} from './seasonOrder';
export type { AdjacentEpisodes, SeasonGroup } from './seasonOrder';

type AnnouncedOf = Pick<MediaItem, 'episodes' | 'releaseStatus'>;

/**
 * Announced episodes without a date: everything after the last one known to be out or dated, while
 * the title goes on. Empty when the title has no dates at all, since then nobody knows.
 */
export function listAnnounced({ episodes, releaseStatus }: AnnouncedOf): Set<EpisodeItem> {
  if (!releaseStatus || /ended|finished|released|cancel/i.test(releaseStatus)) return new Set();
  const ordered = (episodes ?? [])
    .filter(isCounted)
    .sort((a, b) => compareEpisodes(a, b));
  const last = ordered.map((e) => Boolean(e.downloaded || e.watched || e.airDate)).lastIndexOf(true);
  return new Set(last < 0 && !/upcoming/i.test(releaseStatus) ? [] : ordered.slice(last + 1));
}

/** How many seasons are out, without specials, and how many of those have something installed. */
export function countSeasons(groups: SeasonGroup[], today = localTodayIso()) {
  const out = groups.filter(
    (g) => g.seasonNum > 0 && (g.downloadedCount > 0 || g.episodes.some((e) => isMissing(e, today)))
  );
  return { out: out.length, installed: out.filter((g) => g.downloadedCount > 0).length };
}

/** Seasons that can go on their own. Deleting the only one is deleting the title. */
export function listDeletableSeasons(groups: SeasonGroup[], downloads?: Download[]): SeasonGroup[] {
  const installed = groups.filter((g) => g.downloadedCount > 0);
  const regular = installed.filter((g) => g.seasonNum > 0).length;
  return installed.filter(
    (g) =>
      regular > (g.seasonNum > 0 ? 1 : 0) && listSeasonDownloads(downloads, g.seasonNum).length === 0
  );
}

export function sumSize(episodes: EpisodeItem[]): number {
  return episodes.reduce((sum, e) => sum + ((e.downloaded && e.sizeGB) || 0), 0);
}

/** What a season menu says after the name: nothing, how much, or that all of it is there. */
export function describeInstalled(group: SeasonGroup): string {
  if (group.downloadedCount === 0) return '';
  return group.partial ? `, ${group.downloadedCount} / ${group.total} Installed` : ', Installed';
}

/** Display season group for an episode, matching `groupForDisplay`. */
export function episodeDisplaySeason(
  item: Pick<MediaItem, 'episodes' | 'joined'>,
  season: number,
  episode: number
): number {
  const found = item.episodes?.find((e) => (e.season ?? 1) === season && e.number === episode);
  if (found?.place !== undefined) return 1;
  const target = found?.displaySeason ?? season;
  return item.joined
    ? shownSeason(item, target, found?.displaySeason === undefined ? episode : undefined)
    : target;
}

/** The seasons as they are shown, with in-season recaps placed and joined runs combined. */
export function groupForDisplay({ episodes, joined }: Pick<MediaItem, 'episodes' | 'joined'>) {
  if (!episodes || episodes.length === 0) return [];
  const ordered = [...episodes].sort((a, b) => compareEpisodes(a, b, joined));
  return groupEpisodesBySeason(ordered, undefined, (season, ep) => {
    if (ep.place !== undefined) return 1;
    const target = ep.displaySeason ?? season;
    return joined ? shownSeason({ joined }, target, ep.displaySeason === undefined ? ep.number : undefined) : target;
  });
}

/**
 * The aired episodes of a season that is still airing, or null when every episode is out.
 * An episode without a date counts as not aired unless it is downloaded already.
 */
export function listAiredEpisodes(group: SeasonGroup, today: string): EpisodeItem[] | null {
  const aired = group.episodes.filter(
    (e) => e.downloaded || (e.airDate !== '' && e.airDate.slice(0, 10) <= today)
  );
  return aired.length === group.episodes.length ? null : aired;
}

/** The specials that are out. Many of them have no date. */
export function listOutSpecials(group: SeasonGroup, today: string): EpisodeItem[] {
  return group.episodes.filter((e) => e.downloaded || !(e.airDate.slice(0, 10) > today));
}

/** What is neither installed nor downloading. */
export function listMissing(
  episodes: EpisodeItem[],
  isDownloading: (episode: number) => boolean
): number[] {
  return episodes.filter((e) => !e.downloaded && !isDownloading(e.number)).map((e) => e.number);
}

/** Every season has a page, and so do the specials, unless one season is all there is. */
export function hasSeasonPages(groups: SeasonGroup[]): boolean {
  return groups.length > 1;
}

/** The first season with missing episodes that is not chosen already. */
export function findNextSeason(
  groups: SeasonGroup[],
  taken: number[] = [],
  joined?: MediaItem['joined']
): number | undefined {
  const today = localTodayIso();
  const open = groups.filter(
    (g) => (g.seasonNum > 0 || Boolean(joined?.[0])) && !g.allReady && !taken.includes(g.seasonNum)
  );
  // An announced season has nothing to pick yet
  return (open.find((g) => g.episodes.some((e) => isMissing(e, today))) ?? open[0])?.seasonNum;
}

/** What can be watched again: the installed seasons with something seen, and whether that is all. */
export function listSeen(seasonGroups: SeasonGroup[]): { seasons: number[]; isAll: boolean } {
  const installed = seasonGroups
    .filter((g) => g.seasonNum > 0)
    .map((g) => ({ season: g.seasonNum, episodes: listRegular(g.episodes) }))
    .filter(({ episodes }) => episodes.length > 0);
  return {
    seasons: installed.filter((s) => s.episodes.some((e) => e.watched)).map((s) => s.season),
    isAll: installed.length > 0 && installed.every((s) => s.episodes.every((e) => e.watched)),
  };
}

/** The first episode after everything seen of a season, when that one is not installed. */
export function findNextInSeason({ episodes }: SeasonGroup): EpisodeItem | undefined {
  const last = episodes.map((e) => e.watched).lastIndexOf(true);
  return last < 0 ? undefined : episodes[last + 1];
}

/** The season to open: the first with something installed left to watch, or else a started one. */
export function pickDefaultSeason(seasonGroups: SeasonGroup[]): number | undefined {
  const seasons = seasonGroups.filter((g) => g.seasonNum > 0);
  return (
    seasons.find((g) => g.episodes.some((e) => e.downloaded && !e.watched)) ??
    seasons.find((g) => findNextInSeason(g)) ??
    seasons.find((g) => g.downloadedCount > 0) ??
    seasonGroups.find((g) => g.downloadedCount > 0) ??
    seasons.find((g) => g.episodes.some((e) => !e.watched)) ??
    seasonGroups[0]
  )?.seasonNum;
}

/** Whether a movie, title, or season can be marked watched or not watched from loaded episodes. */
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

/** Mark capabilities for a card that may not have loaded its episode list yet. */
export function computeSummaryMarks(item: MediaItem): { canMark: boolean; canUnmark: boolean } {
  const isMovie = isMovieFormat(item.format);
  if (isMovie || item.episodes) return computeDetailMarks(item, undefined, isMovie);
  const hasFiles = Boolean(item.installedEpisodes);
  return {
    canMark: hasFiles && !item.watched,
    canUnmark:
      hasFiles &&
      Boolean(item.watched || item.resumeMinutes || item.resumeEpisode || item.lastPlayedAt),
  };
}
