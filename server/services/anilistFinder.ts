import type { AniListClient } from './anilistClient.js';
import {
  AniListMedia,
  daysApart,
  MatchQuery,
  namesSeason,
  pickAniListMatch,
  SAME_START_DAYS,
} from './anilistMatcher.js';
import type { AnimeIds, ListedEntry } from './animeIds.js';

export interface SeasonQuery extends MatchQuery {
  /** `tv:<TMDB id>` or `movie:<TMDB id>`, when it is known. */
  titleKey?: string;
  /** The episode this is about, and the number the season starts at. */
  episode: number;
  firstEpisode: number;
  /** Every episode of the season with the day it aired, as `2021-01-08`. */
  episodes: { number: number; airDate: string }[];
  /** The seasons before it, when every episode of them is known. */
  before: { airDate: string; count: number }[];
  /** The last entry of the season before, when it is known. */
  previousId?: number;
}

/** One entry of a season, and the episode it begins with. */
export interface SeasonPart {
  media: AniListMedia;
  startsAt: number;
}

export interface FoundEntry {
  media: AniListMedia | null;
  sure: boolean;
  /** Every entry of the season, when they are sure. */
  parts?: SeasonPart[];
  candidates?: AniListMedia[];
}

const SEASON_FORMATS = new Set(['TV', 'TV_SHORT', 'ONA']);
const SERIES_FORMATS = new Set([...SEASON_FORMATS, 'OVA', 'SPECIAL']);
/** More entries than one request answers, and more than any title has of one season. */
const MAX_LISTED = 50;
/** The list is trusted over dates up to here, since streaming and TV can be weeks apart. */
const SAME_SEASON_DAYS = 45;

const isMovie = (media: AniListMedia) => media.format === 'MOVIE';

/** The episode that aired on the day an entry started. */
export function findStart(
  { startDate }: AniListMedia,
  episodes: SeasonQuery['episodes']
): number | undefined {
  const [nearest] = episodes
    .map(({ number, airDate }) => ({ number, days: daysApart(startDate, airDate) }))
    .filter(({ days }) => days <= SAME_START_DAYS)
    .sort((a, b) => a.days - b.days || a.number - b.number);
  return nearest?.number;
}

interface PossibleStart extends SeasonPart {
  /** The list says that it is this season. */
  isPlaced: boolean;
  /** Only counts when the entry before it ends right there. */
  isLoose?: boolean;
}

function matchByOffset(
  query: SeasonQuery,
  media: AniListMedia,
  entry: ListedEntry,
  dated: SeasonQuery['episodes'],
  place: ListedEntry['places'][number]
): PossibleStart[] {
  const isClear = entry.places.every(
    (p) => p.season === query.season && p.offset === place.offset
  );
  if (!isClear || !SEASON_FORMATS.has(media.format ?? '')) return [];
  const startsAt = query.firstEpisode + place.offset;
  if (dated.length === 0 || !media.startDate) {
    const isSameYear = !query.year || !media.year || query.year === media.year;
    return isSameYear ? [{ media, startsAt, isPlaced: true }] : [];
  }
  const airDate = dated.find(({ number }) => number === startsAt)?.airDate;
  const isNear = daysApart(media.startDate, airDate) <= SAME_SEASON_DAYS;
  const isAll = place.offset === 0 && media.episodes === query.episodes.length;
  if (!isNear && !isAll && place.offset === 0) return [];
  return [{ media, startsAt, isPlaced: true, isLoose: !isNear && !isAll }];
}

function matchListedEntry(
  query: SeasonQuery,
  media: AniListMedia,
  entry: ListedEntry,
  dated: SeasonQuery['episodes']
): PossibleStart[] {
  // Sonarr counts seasons like TheTVDB, other libraries like TMDB
  const place = entry.places.find(({ season }) => season === query.season);
  if (entry.places.length > 0 && !place) return [];
  const sameDay =
    dated.length > 0 && media.startDate ? findStart(media, dated) : undefined;
  if (sameDay !== undefined) return [{ media, startsAt: sameDay, isPlaced: Boolean(place) }];
  return place ? matchByOffset(query, media, entry, dated, place) : [];
}

function findStarts(
  query: SeasonQuery,
  series: AniListMedia[],
  listed: ListedEntry[]
): PossibleStart[] {
  const dated = query.episodes.filter((e) => e.airDate);
  return series.flatMap((media): PossibleStart[] => {
    const entry = listed.find(({ id }) => id === media.id)!;
    return matchListedEntry(query, media, entry, dated);
  });
}

function joinParts(starts: PossibleStart[]): { parts: SeasonPart[]; isDoubtful: boolean } {
  const parts: SeasonPart[] = [];
  let isDoubtful = false;
  for (const startsAt of [...new Set(starts.map((s) => s.startsAt))].sort((a, b) => a - b)) {
    const same = starts.filter((s) => s.startsAt === startsAt);
    const usual = same.filter((s) => s.isPlaced && SEASON_FORMATS.has(s.media.format ?? ''));
    const [only, ...others] = usual.length > 0 ? usual : same;
    const last = parts.at(-1);
    const end = last && last.startsAt + (last.media.episodes ?? Infinity);
    // The entry before counts an episode 0
    if (last && end === startsAt + 1 && only.isPlaced) last.startsAt -= 1;
    // Small extras can start while the season goes on
    else if (end !== undefined && startsAt < end) continue;
    if (only.isLoose && end !== startsAt) continue;
    if (others.length > 0) isDoubtful = true;
    parts.push({ media: only.media, startsAt });
  }
  return { parts, isDoubtful };
}

/** Long series are one entry on AniList, which goes on through the seasons they have here. */
function findContinued(query: SeasonQuery, series: AniListMedia[]): SeasonPart | null {
  const [first] = query.episodes;
  if (!first?.airDate) return null;
  const possible = series.flatMap((media): SeasonPart[] => {
    if (!SEASON_FORMATS.has(media.format ?? '')) return [];
    const from = query.before.findIndex(
      ({ airDate }) => daysApart(media.startDate, airDate) <= SAME_START_DAYS
    );
    if (from < 0 || (media.endDate && media.endDate < first.airDate)) return [];
    const covered = query.before.slice(from).reduce((sum, { count }) => sum + count, 0);
    if (media.episodes && media.episodes < covered + query.episodes.length) return [];
    // Without a number of episodes it has to be still airing
    if (!media.episodes && media.endDate) return [];
    return [{ media, startsAt: first.number - covered }];
  });
  return possible.length === 1 ? possible[0] : null;
}

/**
 * Finds the AniList entries of a season. The public list of anime ids says which entries belong to
 * a title, and the day a season started says where each of them begins. What is too new for the
 * list is the sequel of the season before it, and names only count when nothing else is known.
 */
export class AniListFinder {
  constructor(
    private readonly anilist: Pick<AniListClient, 'searchAnime' | 'getMedia' | 'getSequel'>,
    private readonly ids: Pick<AnimeIds, 'findPlaces' | 'findTitle'>
  ) {}

  async find(token: string, query: SeasonQuery): Promise<FoundEntry> {
    const listed = query.titleKey ? await this.ids.findPlaces(query.titleKey) : [];
    const known = await this.findListed(token, query, listed);
    if (known?.sure) return known;
    const next = await this.findSequel(token, query, listed);
    if (next?.sure) return next;
    const named = await this.search(token, query);
    if (named.sure) return named;
    return { ...(known ?? next ?? named), candidates: named.candidates };
  }

  /** The list can say that an entry belongs to another title. */
  private isOther(media: AniListMedia, { titleKey }: SeasonQuery): boolean {
    const title = titleKey && this.ids.findTitle(media.id);
    return Boolean(title) && title !== titleKey;
  }

  private async findListed(
    token: string,
    query: SeasonQuery,
    listed: ListedEntry[]
  ): Promise<FoundEntry | null> {
    if (listed.length === 0) return null;
    const ids = listed.slice(0, MAX_LISTED).map(({ id }) => id);
    const found = await this.anilist.getMedia(token, ids);

    if (query.isMovie) {
      const movies = found.filter(isMovie);
      const [media = null] = movies;
      const isNear = !query.year || !media?.year || Math.abs(media.year - query.year) <= 1;
      return media && { media, sure: movies.length === 1 && isNear };
    }

    const series = found.filter((media) => SERIES_FORMATS.has(media.format ?? ''));
    const { parts, isDoubtful } = joinParts(findStarts(query, series, listed));
    const part = parts.filter((p) => p.startsAt <= query.episode).at(-1);
    if (part) {
      const isWhole = parts[0].startsAt <= query.firstEpisode;
      return { media: part.media, sure: isWhole && !isDoubtful, parts };
    }
    const long = findContinued(query, series);
    return long && { media: long.media, sure: true, parts: [long] };
  }

  private async findSequel(
    token: string,
    query: SeasonQuery,
    listed: ListedEntry[]
  ): Promise<FoundEntry | null> {
    if (query.isMovie || query.season < 2) return null;
    const before = listed
      .flatMap(({ id, places }) => {
        const place = places.find((p) => p.season === query.season - 1);
        return place ? [{ id, offset: place.offset }] : [];
      })
      .sort((a, b) => b.offset - a.offset);
    const previousId = query.previousId ?? before[0]?.id;
    const sequel = previousId ? await this.anilist.getSequel(token, previousId) : null;
    if (!sequel || this.isOther(sequel.media, query)) return null;
    const { media } = sequel;
    const dated = query.episodes.filter((e) => e.airDate);
    if (dated.length > 0 && media.startDate) {
      const isStart = findStart(media, dated) === query.firstEpisode;
      return isStart ? sureOf(media, query) : null;
    }
    const isSameYear = !query.year || !media.year || query.year === media.year;
    if (!isSameYear) return null;
    const { romaji, english, native } = media.title;
    const names = [romaji, english, native, ...(media.synonyms ?? [])];
    return names.some((name) => name && namesSeason(name, query.season))
      ? sureOf(media, query)
      : { media, sure: false };
  }

  private async search(token: string, query: SeasonQuery): Promise<FoundEntry> {
    const airDate = query.episodes.find((e) => e.number === query.firstEpisode)?.airDate;
    const byName = { ...query, airDate };
    const isLater = query.season > 1;
    let candidates = await this.anilist.searchAnime(
      token,
      isLater ? `${query.title} season ${query.season}` : query.title
    );
    let { media, sure } = pickAniListMatch(byName, candidates);
    if (!media && isLater) {
      candidates = await this.anilist.searchAnime(token, query.title);
      ({ media, sure } = pickAniListMatch(byName, candidates));
    }
    if (!media || !sure || this.isOther(media, query)) return { media, sure: false, candidates };
    return { ...sureOf(media, query), candidates };
  }
}

const sureOf = (media: AniListMedia, { firstEpisode }: SeasonQuery): FoundEntry => ({
  media,
  sure: true,
  parts: [{ media, startsAt: firstEpisode }],
});
