import type { ShowEntry } from './animeIds.js';
import type { ListedPlace, ListedSpan, ListSite } from './animeList.js';

export interface SeriesEpisode {
  season: number;
  number: number;
}

/** The entry an episode belongs to, and which episode of the entry it is. */
interface EpisodeOwner {
  id: number;
  /** Usually the same. A file can hold several episodes of the entry. */
  first: number;
  last: number;
}

export interface PlacedSeries<Episode extends SeriesEpisode> {
  owners: Map<Episode, EpisodeOwner>;
  /** Regular episodes no entry has. */
  unplaced: Episode[];
  /** Specials without an entry of their own. */
  specials: Episode[];
  /** Two entries say that it is theirs. The first one is taken. */
  doubled: { episode: Episode; ids: number[] }[];
}

interface Claim extends EpisodeOwner {
  /** It only runs to here because nobody knows its end. */
  isOpen: boolean;
  startsAt: number;
}

const lengthOf = ([from, to]: [number, number | null]) => (to ?? Infinity) - from + 1;

/** Which episode of the entry stands at this number of the season, or null when none does. */
function readSpan({ entry, season }: ListedSpan, number: number): Omit<Claim, 'id'> | null {
  let before = 0;
  for (const range of season) {
    const [from, to] = range;
    if (number < from || (to !== null && number > to)) {
      before += lengthOf(range);
      continue;
    }
    const at = before + number - from;
    const [start] = entry;
    const isOpen = to === null;
    const own = lengthOf(entry);
    const there = season.reduce((sum, r) => sum + lengthOf(r), 0);
    // One episode here can be several of the entry, or the other way around
    const perEpisode = isOpen || own <= there ? 1 : own / there;
    const perEntry = isOpen || there <= own ? 1 : there / own;
    const first = start + Math.floor(at / perEntry) * perEpisode;
    return { first, last: first + perEpisode - 1, isOpen, startsAt: season[0][0] };
  }
  return null;
}

/** The other way around: where an episode of the entry is. A regular season counts more. */
export function findEpisode(
  places: ListedPlace[],
  show: { site: ListSite; id: number },
  number: number
): SeriesEpisode | undefined {
  const own = places
    .filter((place) => place.site === show.site && place.show === show.id)
    .sort((a, b) => Number(a.season === 0) - Number(b.season === 0));
  for (const place of own) {
    for (const { entry, season } of place.spans) {
      if (number < entry[0] || number > (entry[1] ?? Infinity)) continue;
      const there = season.reduce((sum, range) => sum + lengthOf(range), 0);
      const each = entry[1] === null ? 1 : there / lengthOf(entry);
      let left = Math.floor((number - entry[0]) * each);
      for (const range of season) {
        if (left < lengthOf(range)) return { season: place.season, number: range[0] + left };
        left -= lengthOf(range);
      }
    }
  }
  return undefined;
}

function listClaims(
  id: number,
  places: ListedPlace[],
  { season, number }: SeriesEpisode
): Claim[] {
  return places
    .filter((place) => place.season === season)
    .flatMap(({ spans }) => spans.flatMap((span) => readSpan(span, number) ?? []))
    .map((claim) => ({ id, ...claim }));
}

/** An entry without a known end stops where the next one starts. */
function pickClaims(claims: Claim[]): Claim[] {
  const closed = claims.filter((claim) => !claim.isOpen);
  if (closed.length > 0) return closed;
  const latest = Math.max(...claims.map((claim) => claim.startsAt));
  return claims.filter((claim) => claim.startsAt === latest);
}

/**
 * Divides the episodes of a series between its AniList entries. An episode of an entry can be
 * listed as a special and as a regular episode. It is the regular one then.
 */
export function placeSeries<Episode extends SeriesEpisode>(
  show: { site: ListSite; id: number },
  episodes: Episode[],
  entries: ShowEntry[]
): PlacedSeries<Episode> {
  const own = entries.map(({ id, places }) => ({
    id,
    places: places.filter((p) => p.site === show.site && p.show === show.id),
  }));
  const placed: PlacedSeries<Episode> = { owners: new Map(), unplaced: [], specials: [], doubled: [] };
  const regular = new Set<string>();
  const inOrder = [...episodes].sort((a, b) => Number(a.season === 0) - Number(b.season === 0));
  for (const episode of inOrder) {
    const isSpecial = episode.season === 0;
    const claims = pickClaims(own.flatMap(({ id, places }) => listClaims(id, places, episode))).filter(
      ({ id, first }) => !isSpecial || !regular.has(`${id}:${first}`)
    );
    const [owner] = claims;
    if (!owner) {
      placed[isSpecial ? 'specials' : 'unplaced'].push(episode);
      continue;
    }
    const { id, first, last } = owner;
    placed.owners.set(episode, { id, first, last });
    for (let n = first; n <= last && !isSpecial; n += 1) regular.add(`${id}:${n}`);
    const ids = [...new Set(claims.map((claim) => claim.id))];
    if (ids.length > 1) placed.doubled.push({ episode, ids });
  }
  return placed;
}
