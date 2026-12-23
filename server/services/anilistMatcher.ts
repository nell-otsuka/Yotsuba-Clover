/**
 * Picks the AniList entry for a title (and a season of a series) from search results.
 *
 * A match is only "sure" when the name, the year and the kind (movie or series) all agree, and no
 * other result fits as well. Episode counts are not used: a library often holds only part of a
 * season. Anything else needs the user to confirm or pick the entry,
 * and nothing is synced until they do.
 */

export interface AniListMedia {
  id: number;
  format: string | null;
  episodes: number | null;
  year: number | null;
  title: { romaji?: string | null; english?: string | null; native?: string | null };
  synonyms?: string[] | null;
  cover?: string | null;
}

export interface MatchQuery {
  title: string;
  originalTitle?: string;
  year?: number;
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

function score(media: AniListMedia, query: MatchQuery, wanted: string[]): number {
  const known = names(media);
  let points = 0;
  if (wanted.some((w) => known.includes(w))) points += 4;
  else if (wanted.some((w) => known.some((k) => k.startsWith(w) || w.startsWith(k)))) points += 1;
  if (rightKind(media, query.isMovie)) points += 2;
  if (query.year && media.year === query.year) points += 2;
  return points;
}

export function pickAniListMatch(query: MatchQuery, results: AniListMedia[]): MatchResult {
  const wanted = [query.title, query.originalTitle]
    .filter((t): t is string => Boolean(t?.trim()))
    .map(normalizeTitle)
    .filter(Boolean);
  if (results.length === 0 || wanted.length === 0) return { media: null, sure: false };

  const ranked = results
    .map((media, order) => ({ media, points: score(media, query, wanted), order }))
    .sort((a, b) => b.points - a.points || a.order - b.order);
  const best = ranked[0].media;

  const sameName = wanted.some((w) => names(best).includes(w));
  const sameYear = Boolean(query.year) && best.year === query.year;
  // Later seasons are separate AniList entries with their own names, so they are always confirmed.
  const sure =
    query.season === 1 &&
    sameName &&
    sameYear &&
    rightKind(best, query.isMovie) &&
    // Two results that both fit equally well means the name alone cannot tell them apart.
    !(ranked[1] && ranked[1].points === ranked[0].points);

  return { media: best, sure };
}
