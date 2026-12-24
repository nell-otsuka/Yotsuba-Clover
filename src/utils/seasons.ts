import { EpisodeItem } from '../types';

export interface SeasonGroup {
  seasonNum: number;
  year: string;
  episodes: EpisodeItem[];
  total: number;
  downloadedCount: number;
  allReady: boolean;
  partial: boolean;
}

export function groupEpisodesBySeason(episodes?: EpisodeItem[]): SeasonGroup[] {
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
        year: eps.map((e) => e.airDate.slice(0, 4)).filter(Boolean).sort()[0] ?? '',
        episodes: eps,
        total: eps.length,
        downloadedCount,
        allReady: downloadedCount === eps.length && eps.length > 0,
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
  return groups.find((g) => !g.allReady && !taken.includes(g.seasonNum))?.seasonNum;
}

export function getAdjacentDownloadedEpisodes(
  episodes: EpisodeItem[] | undefined,
  season: number,
  epNumber: number
): { prev: EpisodeItem | null; next: EpisodeItem | null } {
  const ordered = (episodes || [])
    .filter((e) => e.downloaded)
    .sort((a, b) => (a.season ?? 1) - (b.season ?? 1) || a.number - b.number);
  const idx = ordered.findIndex(
    (e) => (e.season ?? 1) === season && e.number === epNumber
  );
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
