import { daysApart, SAME_START_DAYS } from './anilistMatcher.js';

/** An AniList entry, as far as it is needed to tell whether it is a whole series or a movie. */
export interface AnimeRun {
  format: string | null;
  episodes: number | null;
  /** The first and last day it aired, or blank. */
  start: string;
  end: string;
  /** Present on MOVIE entries to filter theatrical films out of Season 0 specials. */
  titles?: string[];
}

/** The running numbers of every season that is only a part of one run. */
export type JoinedSeasons = Record<
  number,
  {
    from: number;
    to: number;
    /** Every number by its real one, when they do not simply go on. */
    numbers?: Record<number, number>;
  }
>;

const RUN_FORMATS = new Set(['TV', 'TV_SHORT', 'ONA']);

/**
 * TheTVDB divides some anime into seasons that were one run without any. They are joined when one
 * AniList entry has exactly as many episodes and the same first and last day as all seasons
 * together. Undefined when that is not certain.
 */
export function findJoined(
  episodes: { season: number; number: number; airDate?: string }[],
  runs: AnimeRun[] | undefined
): JoinedSeasons | undefined {
  if (!runs?.length) return undefined;
  const regular = episodes
    .filter((e) => e.season > 0)
    .sort((a, b) => a.season - b.season || a.number - b.number);
  const joined: JoinedSeasons = {};
  let [season, number] = [0, 0];
  for (const [i, episode] of regular.entries()) {
    if (episode.season === season + 1) [season, number] = [season + 1, 0];
    number += 1;
    // A gap, or a season that does not begin with 1
    if (episode.season !== season || episode.number !== number) return undefined;
    joined[season] = { from: i + 2 - number, to: i + 1 };
  }
  if (season < 2) return undefined;
  const isWhole = (run: AnimeRun) =>
    RUN_FORMATS.has(run.format ?? '') &&
    run.episodes === regular.length &&
    daysApart(run.start, regular[0].airDate) <= SAME_START_DAYS &&
    daysApart(run.end, regular.at(-1)!.airDate) <= SAME_START_DAYS;
  return runs.filter(isWhole).length === 1 ? joined : undefined;
}

/** A title that is shown as one list has no seasons to count, and no new one. */
export function withJoined<T extends object>(item: T, joined: JoinedSeasons | undefined) {
  return joined ? { ...item, joined, seasonsCount: 1, newSeason: undefined } : item;
}
