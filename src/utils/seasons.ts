import type { Download, EpisodeItem, MediaItem } from '../types';
import { listSeasonDownloads } from './downloads';
import { localTodayIso, shownNumber, shownSeason } from './format';

type AnnouncedOf = Pick<MediaItem, 'episodes' | 'releaseStatus'>;

export interface SeasonGroup {
  seasonNum: number;
  year: string;
  episodes: EpisodeItem[];
  total: number;
  downloadedCount: number;
  /** Something is installed, and no episode that has aired is missing. */
  allReady: boolean;
  partial: boolean;
}

const effectiveSeason = (ep: EpisodeItem) => ep.displaySeason ?? ep.season ?? 1;

/** An uninstalled recap placed inside a regular season should never block or mark it incomplete. */
export function isOptionalRecap(episode: EpisodeItem): boolean {
  return !episode.downloaded && episode.specialKind === 'recap' && episode.displaySeason !== undefined;
}

function episodeSortKey(
  ep: EpisodeItem,
  joined?: MediaItem['joined']
): [number, number, number, number] {
  if (ep.displaySeason !== undefined) {
    const targetSeason = ep.displaySeason;
    const after = ep.afterEpisode ?? 0;
    const pos = joined ? shownNumber({ joined }, after, targetSeason) : after;
    return [joined ? 1 : targetSeason, pos, 1, ep.number];
  }
  const ownSeason = ep.season ?? 1;
  const pos = joined && ownSeason > 0 ? shownNumber({ joined }, ep.number, ownSeason) : ep.number;
  return [joined && ownSeason > 0 ? 1 : ownSeason, pos, 0, ep.number];
}

function compareEpisodes(a: EpisodeItem, b: EpisodeItem, joined?: MediaItem['joined']): number {
  const ka = episodeSortKey(a, joined);
  const kb = episodeSortKey(b, joined);
  return ka[0] - kb[0] || ka[1] - kb[1] || ka[2] - kb[2] || ka[3] - kb[3];
}

/** Not installed although it is out. Without a date, it counts as out. */
export function isMissing(episode: EpisodeItem, today: string): boolean {
  if (isOptionalRecap(episode)) return false;
  return !episode.downloaded && !(episode.airDate.slice(0, 10) > today);
}

/**
 * Announced episodes without a date: everything after the last one known to be out or dated, while
 * the title goes on. Empty when the title has no dates at all, since then nobody knows.
 */
export function listAnnounced({ episodes, releaseStatus }: AnnouncedOf): Set<EpisodeItem> {
  if (!releaseStatus || /ended|finished|released|cancel/i.test(releaseStatus)) return new Set();
  const ordered = (episodes ?? [])
    .filter((e) => (e.season ?? 1) > 0)
    .sort((a, b) => (a.season ?? 1) - (b.season ?? 1) || a.number - b.number);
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

export function groupEpisodesBySeason(
  episodes?: EpisodeItem[],
  today = localTodayIso(),
  placeOf: (season: number, ep: EpisodeItem) => number = (season) => season
): SeasonGroup[] {
  if (!episodes || episodes.length === 0) return [];
  const map = new Map<number, EpisodeItem[]>();

  episodes.forEach((ep) => {
    const s = placeOf(ep.season ?? 1, ep);
    if (!map.has(s)) map.set(s, []);
    map.get(s)!.push(ep);
  });

  return Array.from(map.entries())
    // Specials come after the seasons
    .sort(([a], [b]) => (a || Infinity) - (b || Infinity) || 0)
    .map(([seasonNum, eps]) => {
      const downloadedCount = eps.filter((e) => e.downloaded).length;
      return {
        seasonNum,
        year:
          eps
            .map((e) => e.airDate.slice(0, 4))
            .filter(Boolean)
            .sort()[0] ?? '',
        episodes: eps,
        total: eps.length,
        downloadedCount,
        allReady: downloadedCount > 0 && !eps.some((e) => isMissing(e, today)),
        partial: downloadedCount > 0 && eps.some((e) => !e.downloaded && !isOptionalRecap(e)),
      };
    });
}

/** The seasons as they are shown, with in-season recaps placed and joined runs combined. */
export function groupForDisplay({ episodes, joined }: Pick<MediaItem, 'episodes' | 'joined'>) {
  if (!episodes || episodes.length === 0) return [];
  const ordered = [...episodes].sort((a, b) => compareEpisodes(a, b, joined));
  return groupEpisodesBySeason(ordered, undefined, (season, ep) => {
    const target = ep.displaySeason ?? season;
    return joined ? shownSeason({ joined }, target) : target;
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
export function findNextSeason(groups: SeasonGroup[], taken: number[] = []): number | undefined {
  const today = localTodayIso();
  const open = groups.filter((g) => g.seasonNum > 0 && !g.allReady && !taken.includes(g.seasonNum));
  // An announced season has nothing to pick yet
  return (open.find((g) => g.episodes.some((e) => isMissing(e, today))) ?? open[0])?.seasonNum;
}

/**
 * Every episode and special in the order they came out. One without a date stays behind the one
 * before it in its season, and seasons without any date come last.
 */
export function orderByRelease(episodes: EpisodeItem[] | undefined): EpisodeItem[] {
  const dated = groupEpisodesBySeason(episodes).flatMap((group) => {
    const inSeason = [...group.episodes].sort((a, b) => a.number - b.number);
    let day = inSeason.find((e) => e.airDate)?.airDate.slice(0, 10) ?? '9999';
    return inSeason.map((episode) => {
      day = episode.airDate.slice(0, 10) || day;
      return { episode, day };
    });
  });
  // On the same day, the seasons keep their order
  return dated.sort((a, b) => a.day.localeCompare(b.day)).map(({ episode }) => episode);
}

/** The episode to watch next: after everything seen, or else the first one left. */
export function findNextInOrder(ordered: EpisodeItem[]): EpisodeItem | undefined {
  const after = ordered.slice(ordered.map((e) => e.watched).lastIndexOf(true) + 1);
  const isLeft = (e: EpisodeItem) => e.downloaded && !e.watched;
  return after.find(isLeft) ?? ordered.find(isLeft) ?? after[0];
}

export interface AdjacentEpisodes {
  prev: EpisodeItem | null;
  /** The very next episode, when it is installed. */
  next: EpisodeItem | null;
  /** The very next episode, when it is out but not installed. */
  missing: EpisodeItem | null;
  /** Where to go on after the missing ones. */
  afterMissing: EpisodeItem | null;
}

/** What comes before and after an episode. Specials are a list of their own, except by release. */
export function getAdjacentEpisodes(
  episodes: EpisodeItem[] | undefined,
  season: number,
  epNumber: number,
  today = localTodayIso(),
  byRelease = false,
  skipRecaps = false
): AdjacentEpisodes {
  const all = episodes || [];
  const current = all.find((e) => (e.season ?? 1) === season && e.number === epNumber);
  const isRegular = current ? effectiveSeason(current) > 0 : season > 0;
  const ordered = byRelease
    ? // Nobody waits for a special or optional recap that is not installed
      orderByRelease(all).filter((e) => (e.season !== 0 && !isOptionalRecap(e)) || e.downloaded)
    : all
        .filter((e) => (effectiveSeason(e) > 0) === isRegular)
        .sort((a, b) => compareEpisodes(a, b));
  const idx = ordered.findIndex((e) => (e.season ?? 1) === season && e.number === epNumber);
  if (idx < 0) return { prev: null, next: null, missing: null, afterMissing: null };
  const file = ordered[idx].jellyfinEpisodeId;
  // Several episodes can share one file, which plays them all
  const isOther = (e: EpisodeItem) => !file || e.jellyfinEpisodeId !== file;
  // What was seen elsewhere or skipped as a recap is nothing to wait for or to get
  const following = ordered
    .slice(idx + 1)
    .filter(
      (e) =>
        isOther(e) &&
        (e.downloaded || (!e.watched && !isOptionalRecap(e))) &&
        (!skipRecaps || e.specialKind !== 'recap')
    );
  const installed = following.find((e) => e.downloaded) ?? null;
  const isNext = installed !== null && installed === following[0];
  const isOut = Boolean(following[0]?.airDate && following[0].airDate.slice(0, 10) <= today);
  return {
    prev:
      ordered
        .slice(0, idx)
        .filter((e) => e.downloaded && isOther(e))
        .at(-1) ?? null,
    next: isNext ? installed : null,
    // Without a date, a later episode in the library shows that it is out
    missing: !isNext && (isOut || installed) ? following[0] : null,
    afterMissing: isNext ? null : installed,
  };
}

/** The first unwatched episode after this one, unless something is missing between. */
export function findNextUp(
  episodes: EpisodeItem[] | undefined,
  season: number,
  epNumber: number,
  skipRecaps = false
): EpisodeItem | null {
  const current = episodes?.find((e) => (e.season ?? 1) === season && e.number === epNumber);
  if (season === 0 && current?.displaySeason === undefined) return null;
  let { next } = getAdjacentEpisodes(episodes, season, epNumber, undefined, false, skipRecaps);
  while (next?.watched) {
    next = getAdjacentEpisodes(
      episodes,
      next.season ?? 1,
      next.number,
      undefined,
      false,
      skipRecaps
    ).next;
  }
  return next;
}

/** What can be watched again: the installed seasons with something seen, and whether that is all. */
export function listSeen(seasonGroups: SeasonGroup[]): { seasons: number[]; isAll: boolean } {
  const installed = seasonGroups
    .filter((g) => g.seasonNum > 0)
    .map((g) => ({ season: g.seasonNum, episodes: g.episodes.filter((e) => e.downloaded && !e.unnumbered) }))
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
