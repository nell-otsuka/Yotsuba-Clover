import type { ShowEntry } from './animeIds.js';
import type { ListedPlace, ListedSpan, ListSite } from './animeList.js';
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

/** Formats that stand beside a series, often as its specials. */
export const isExtra = (format: string) => ['SPECIAL', 'OVA', 'ONA', 'TV_SHORT'].includes(format);

/** A special of that very day. With more of them than the entry has, nobody can tell which is meant. */
function findSpecialByDay<Episode extends DatedEpisode>(episodes: Episode[], day: string, total = 1) {
  const found = episodes.filter((ep) => ep.season === 0 && ep.airDate === day);
  return found.length <= total ? found.sort((a, b) => a.number - b.number)[0] : undefined;
}

/** What has to be known about an entry to find where it begins. */
export interface StartingEntry {
  startDate: string;
  format: string;
  episodes?: number;
}

export function findStart<Episode extends DatedEpisode>(
  episodes: Episode[],
  { startDate, format, episodes: total }: StartingEntry
): Episode | undefined {
  const special = isExtra(format) ? findSpecialByDay(episodes, startDate, total) : undefined;
  // The others are often a season of their own
  if (special && (format === 'SPECIAL' || format === 'OVA')) return special;
  return findStartByDay(episodes, startDate) ?? special;
}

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

/** Counts on from the start, also into the seasons after it, for as many episodes as it has. Specials stay specials. */
export function countOn(
  show: { site: ListSite; id: number },
  start: SeriesEpisode,
  episodes: SeriesEpisode[],
  total = Infinity
): ListedPlace[] {
  if (start.season === 0) {
    const count = Number.isFinite(total) ? total : 1;
    const spans: ListedSpan[] = [{ entry: [1, count], season: [[start.number, start.number + count - 1]] }];
    return [{ site: show.site, show: show.id, season: 0, spans }];
  }
  if (!episodes.some((ep) => ep.season >= start.season)) {
    const end = (n: number) => (Number.isFinite(total) ? n + total - 1 : null);
    const spans: ListedSpan[] = [{ entry: [1, end(1)], season: [[start.number, end(start.number)]] }];
    return [{ site: show.site, show: show.id, season: start.season, spans }];
  }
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

/** After a longer break, a season can be another entry that nobody has linked yet. */
const BREAK_DAYS = 35;

/**
 * The list only knows the episodes there were when somebody last looked. The last entry of a
 * series goes on for as long as it airs, also into a season that begins right after.
 */
export function goOn(
  show: { site: ListSite; id: number },
  entries: ShowEntry[],
  episodes: DatedEpisode[],
  getFacts: (id: number) => { status: string; episodes?: number } | undefined,
  isFull: boolean
): ShowEntry[] {
  const ends = entries.flatMap(({ id, places }) =>
    places
      .filter((place) => place.site === show.site && place.show === show.id && place.season > 0)
      .flatMap((place) => place.spans.map((span) => ({ id, place, span, from: span.season.at(-1)![0] })))
  );
  const [last] = ends.sort((a, b) => b.place.season - a.place.season || b.from - a.from);
  const facts = last && getFacts(last.id);
  if (facts?.status !== 'RELEASING') return entries;
  const { place, span } = last;
  const [first, to] = span.entry;
  // Two that are cut differently cannot be counted on
  const [[from, end]] = span.season;
  const isEven = to === null || end === null ? to === end : to - first === end - from;
  if (span.season.length > 1 || !isEven) return entries;
  const seasons = isFull ? listNext(episodes, place.season) : [place.season];
  const total = (facts.episodes ?? Infinity) - first + 1;
  if (total < 1) return entries;
  const next = countOn(show, { season: place.season, number: from }, episodes.filter((ep) => seasons.includes(ep.season)), total);
  if (next.length === 0) return entries;
  const moved = next.map((own) => ({
    ...own,
    spans: own.spans.map(({ entry: [a, b], season }): ListedSpan => ({
      entry: [a + first - 1, b === null ? null : b + first - 1], season,
    })),
  }));
  const rest = { ...place, spans: place.spans.filter((own) => own !== span) };
  return entries.map((entry) =>
    entry.id === last.id
      ? { ...entry, places: [...entry.places.filter((own) => own !== place), ...(rest.spans.length > 0 ? [rest] : []), ...moved] }
      : entry
  );
}

/** A season and those that begin right after the one before. */
function listNext(episodes: DatedEpisode[], season: number): number[] {
  const daysOf = (number: number) =>
    episodes.flatMap((ep) => (ep.season === number && ep.airDate ? [Date.parse(ep.airDate)] : []));
  const seasons = [season];
  for (;;) {
    const now = seasons.at(-1)!;
    const gap = Math.min(...daysOf(now + 1)) - Math.max(...daysOf(now));
    if (!Number.isFinite(gap) || gap > BREAK_DAYS * DAY_MS) return seasons;
    seasons.push(now + 1);
  }
}
