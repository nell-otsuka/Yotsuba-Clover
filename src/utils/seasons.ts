import { EpisodeItem } from '../types';
import { localTodayIso } from './format';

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

/** Not installed although it is out. Without a date, it counts as out. */
function isMissing(episode: EpisodeItem, today: string): boolean {
  return !episode.downloaded && !(episode.airDate.slice(0, 10) > today);
}

/** How many seasons are out, without specials, and how many of those have something installed. */
export function countSeasons(groups: SeasonGroup[], today = localTodayIso()) {
  const out = groups.filter(
    (g) => g.seasonNum > 0 && (g.downloadedCount > 0 || g.episodes.some((e) => isMissing(e, today)))
  );
  return { out: out.length, installed: out.filter((g) => g.downloadedCount > 0).length };
}

/** What a season menu says after the name of a season: nothing, how much, or that it is complete. */
export function describeInstalled(group: SeasonGroup): string {
  if (group.downloadedCount === 0) return '';
  return group.allReady ? ' · Installed' : ` · ${group.downloadedCount}/${group.total}`;
}

export function groupEpisodesBySeason(
  episodes?: EpisodeItem[],
  today = localTodayIso()
): SeasonGroup[] {
  if (!episodes || episodes.length === 0) return [];
  const map = new Map<number, EpisodeItem[]>();

  episodes.forEach((ep) => {
    const s = ep.season ?? 1;
    if (!map.has(s)) map.set(s, []);
    map.get(s)!.push(ep);
  });

  return Array.from(map.entries())
    .sort((a, b) => a[0] - b[0])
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
        partial: downloadedCount > 0 && downloadedCount < eps.length,
      };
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

/** The first one that is neither downloaded nor downloading, or else the latest one. */
export function pickStartEpisode(
  aired: EpisodeItem[],
  isDownloading: (episode: number) => boolean
): number | undefined {
  return (aired.find((e) => !e.downloaded && !isDownloading(e.number)) ?? aired.at(-1))?.number;
}

/** The first season with missing episodes that is not chosen already. */
export function findNextSeason(groups: SeasonGroup[], taken: number[] = []): number | undefined {
  const today = localTodayIso();
  const open = groups.filter((g) => !g.allReady && !taken.includes(g.seasonNum));
  // An announced season has nothing to pick yet
  return (open.find((g) => g.episodes.some((e) => isMissing(e, today))) ?? open[0])?.seasonNum;
}

export function getAdjacentDownloadedEpisodes(
  episodes: EpisodeItem[] | undefined,
  season: number,
  epNumber: number
): { prev: EpisodeItem | null; next: EpisodeItem | null } {
  const ordered = (episodes || [])
    .filter((e) => e.downloaded)
    .sort((a, b) => (a.season ?? 1) - (b.season ?? 1) || a.number - b.number);
  const idx = ordered.findIndex((e) => (e.season ?? 1) === season && e.number === epNumber);
  if (idx < 0) return { prev: null, next: null };
  return {
    prev: idx > 0 ? ordered[idx - 1] : null,
    next: idx < ordered.length - 1 ? ordered[idx + 1] : null,
  };
}

/** The season to open: the first with something installed left to watch. */
export function pickDefaultSeason(seasonGroups: SeasonGroup[]): number | undefined {
  return (
    seasonGroups.find((g) => g.seasonNum > 0 && g.episodes.some((e) => e.downloaded && !e.watched))
      ?.seasonNum ??
    seasonGroups.find((g) => g.seasonNum > 0 && g.downloadedCount > 0)?.seasonNum ??
    seasonGroups.find((g) => g.downloadedCount > 0)?.seasonNum ??
    seasonGroups.find((g) => g.seasonNum > 0)?.seasonNum ??
    seasonGroups[0]?.seasonNum
  );
}
