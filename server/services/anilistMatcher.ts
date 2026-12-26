/**
 * Picks the AniList entry for a title (and a season of a series) from search results.
 *
 * A match is only "sure" when the name, the year and the kind (movie or series) all agree, and no
 * other result fits as well. A later season has to be named as well. Episode counts are not used: a library often holds only part of a
 * season. Anything else needs the user to confirm or pick the entry,
 * and nothing is synced until they do.
 */

export interface AniListMedia {
  id: number;
  format: string | null;
  episodes: number | null;
  year: number | null;
  /** The first and last day it aired, as `2021-01-08`. */
  startDate?: string;
  endDate?: string;
  title: { romaji?: string | null; english?: string | null; native?: string | null };
  synonyms?: string[] | null;
  cover?: string | null;
}

export interface MatchQuery {
  title: string;
  originalTitle?: string;
  /** Year of this season, not of the whole series. */
  year?: number;
  /** The day its first episode aired, as `2021-01-08`. */
  airDate?: string;
  isMovie: boolean;
  season: number;
}

export interface MatchResult {
  media: AniListMedia | null;
  sure: boolean;
}

const SERIES_FORMATS = new Set(['TV', 'TV_SHORT', 'ONA', 'OVA', 'SPECIAL']);

/** Lower case letters and digits only, so punctuation and spacing never decide a match. */
export function normalizeTitle(title: string): string {
  return title
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

function names(media: AniListMedia): string[] {
  return [media.title.romaji, media.title.english, media.title.native, ...(media.synonyms || [])]
    .filter((n): n is string => Boolean(n))
    .map(normalizeTitle)
    .filter(Boolean);
}

function rightKind(media: AniListMedia, isMovie: boolean): boolean {
  return isMovie ? media.format === 'MOVIE' : SERIES_FORMATS.has(media.format || '');
}

const ROMAN = ['', 'i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii', 'ix', 'x'];
const KANJI = ['', '一', '二', '三', '四', '五', '六', '七', '八', '九', '十'];

/** The part of a name that says which season it is. */
function seasonPattern(season: number): RegExp {
  const or = (list: string[]) => (list[season] ? `|${list[season]}` : '');
  return new RegExp(
    `\\b(season ?${season}|${season}(st|nd|rd|th) season|s0?${season})\\b` +
      `| (${season}${or(ROMAN)})$|第(${season}${or(KANJI)})期|(?<!\\d)${season}期`,
    'u'
  );
}

/** Whether a name says which season it is, like `Title 2nd Season`, `Title II` or `Title 第2期`. */
export function namesSeason(name: string, season: number): boolean {
  return seasonPattern(season).test(normalizeTitle(name));
}

/** `Title 2nd Season` is `Title`. */
function withoutSeason(name: string, season: number): string {
  return normalizeTitle(name.replace(seasonPattern(season), ' '));
}

const DAY_MS = 86_400_000;
/** Dates differ by time zones and early showings. */
export const SAME_START_DAYS = 3;

export function daysApart(a?: string, b?: string): number {
  if (!a || !b) return Infinity;
  return Math.abs(Date.parse(a) - Date.parse(b)) / DAY_MS;
}

function score(media: AniListMedia, query: MatchQuery, wanted: string[]): number {
  const known = names(media);
  let points = 0;
  // The plain name belongs to the first season
  if (query.season === 1 && wanted.some((w) => known.includes(w))) points += 4;
  else if (wanted.some((w) => known.some((k) => k.startsWith(w) || w.startsWith(k)))) points += 1;
  if (rightKind(media, query.isMovie)) points += 2;
  if (query.year && media.year === query.year) points += 2;
  if (query.season > 1 && known.some((k) => namesSeason(k, query.season))) points += 3;
  if (daysApart(media.startDate, query.airDate) <= SAME_START_DAYS) points += 4;
  return points;
}

export function pickAniListMatch(query: MatchQuery, results: AniListMedia[]): MatchResult {
  const wanted = [query.title, query.originalTitle]
    .filter((t): t is string => Boolean(t?.trim()))
    .map(normalizeTitle)
    .filter(Boolean);
  // Specials are spread over many small entries, so there is nothing to suggest for them
  const possible = results.filter(
    // A later season cannot have started before its own year, and is never a movie
    (m) =>
      query.season === 1 ||
      (rightKind(m, false) && (!query.year || !m.year || m.year >= query.year))
  );
  if (query.season === 0 || possible.length === 0 || wanted.length === 0) {
    return { media: null, sure: false };
  }

  const ranked = possible
    .map((media, order) => ({ media, points: score(media, query, wanted), order }))
    .sort((a, b) => b.points - a.points || a.order - b.order);
  const best = ranked[0].media;

  const { season } = query;
  const known = names(best);
  // A later season has to say which one it is
  const own = season === 1 ? known : known.filter((name) => namesSeason(name, season));
  const sameName = own.some((name) =>
    wanted.some((w) => name === w || withoutSeason(name, season) === withoutSeason(w, season))
  );
  const sameYear = Boolean(query.year) && best.year === query.year;
  const isOtherDay =
    Boolean(query.airDate && best.startDate) &&
    season > 1 &&
    daysApart(best.startDate, query.airDate) > SAME_START_DAYS;
  const sure =
    sameName &&
    sameYear &&
    !isOtherDay &&
    rightKind(best, query.isMovie) &&
    // Two results that both fit equally well means the name alone cannot tell them apart.
    !(ranked[1] && ranked[1].points === ranked[0].points);

  return { media: best, sure };
}
