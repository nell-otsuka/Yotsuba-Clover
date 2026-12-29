import type { ListedPlace, ListSite } from './animeList.js';
import type { SeriesEpisode } from './animePlaces.js';

/** Finds where an entry begins in a series that no list has, by the day it started. */

export interface DatedEpisode extends SeriesEpisode {
  airDate?: string;
}

const DAY_MS = 86_400_000;
/** The first one of a season can be shown early or late. */
const SEASON_DAYS = 8;
/** In the middle of a season, the week before and after are other episodes. */
const EPISODE_DAYS = 1;

/** A season that began with the entry, otherwise the episode of that day for a second half. */
export function findStartByDay<Episode extends DatedEpisode>(
  episodes: Episode[],
  day: string
): Episode | undefined {
  // Only a whole day says anything
  if (day.length < 10) return undefined;
  const regular = episodes.filter((ep) => ep.season > 0 && ep.airDate);
  const daysOff = (ep: Episode) => Math.abs(Date.parse(ep.airDate!) - Date.parse(day)) / DAY_MS;
  const closest = (among: Episode[], maxDays: number) =>
    among
      .filter((ep) => daysOff(ep) <= maxDays)
      .sort((a, b) => daysOff(a) - daysOff(b) || a.season - b.season || a.number - b.number)[0];
  const first = new Map<number, Episode>();
  for (const ep of regular) {
    const known = first.get(ep.season);
    if (!known || ep.number < known.number) first.set(ep.season, ep);
  }
  return closest([...first.values()], SEASON_DAYS) ?? closest(regular, EPISODE_DAYS);
}

/** Counts on from the start, also into the seasons after it, for as many episodes as it has. */
export function countOn(
  show: { site: ListSite; id: number },
  start: SeriesEpisode,
  episodes: SeriesEpisode[],
  total = Infinity
): ListedPlace[] {
  const seasons = [...new Set(episodes.map((ep) => ep.season))]
    .filter((season) => season >= start.season)
    .sort((a, b) => a - b);
  const places: ListedPlace[] = [];
  let next = 1;
  for (const season of seasons) {
    if (next > total) break;
    const from = season === start.season ? start.number : 1;
    const last = Math.max(...episodes.filter((ep) => ep.season === season).map((ep) => ep.number));
    const isLast = season === seasons.at(-1);
    const count = Math.min(isLast ? Infinity : last - from + 1, total - next + 1);
    const to = (start: number) => (count === Infinity ? null : start + count - 1);
    places.push({
      site: show.site,
      show: show.id,
      season,
      spans: [{ entry: [next, to(next)], season: [[from, to(from)]] }],
    });
    next += count;
  }
  return places;
}
