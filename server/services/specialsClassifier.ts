import { normalizeTitle } from './downloads/releaseName.js';
import { NO_EPISODE } from './downloads/specials.js';

export type SpecialKind = 'special' | 'ova' | 'recap' | 'movie';

export interface SpecialMovieHint {
  title?: string;
  titles?: string[];
  airDate?: string;
  /** When true (for example search-derived hints), match by title rather than airDate alone. */
  matchByTitle?: boolean;
}

export interface SpecialsContext {
  usualRuntimeMin?: number;
  movies?: SpecialMovieHint[];
}

export interface ClassifiableEpisode {
  season?: number;
  number?: number;
  title: string;
  overview?: string;
  durationMin?: number;
  airDate?: string;
  downloaded?: boolean;
  airsBeforeSeason?: number;
  airsBeforeEpisode?: number;
  airsAfterSeason?: number;
}

export type ClassifiedEpisode<T extends ClassifiableEpisode> = Omit<
  T,
  'airsBeforeSeason' | 'airsBeforeEpisode' | 'airsAfterSeason'
> & {
  specialKind?: SpecialKind;
  displaySeason?: number;
  afterEpisode?: number;
};

interface DatedRegularEpisode {
  number: number;
  ms: number;
}

interface RegularSeasonInfo {
  season: number;
  maxEpisode: number;
  datedEpisodes: DatedRegularEpisode[];
  firstMs?: number;
  lastMs?: number;
  firstYear?: number;
  lastYear?: number;
}

const DAY_MS = 86_400_000;
const SAME_DAY_TOLERANCE_MS = 3 * DAY_MS;
const SEASON_END_GRACE_MS = 14 * DAY_MS;

const STANDALONE_OP_ED_RE =
  /^(?:(?:clean|creditless|textless)\s+)?(?:op|ed|opening|ending)(?:\s+(?:theme|song|sequence|credits))?(?:\s*#?\d+)?(?:\s*\([^)]*\))?$/i;

const EXTRA_DESC_RE =
  /\b(?:behind the scenes|making[- ]of|featurettes?|deleted scenes?|bloopers?|gag reel|outtakes?|cast interviews?|interviews?|table read|audio commentary|inside (?:the )?episode|sneak peek|first look|comic-con|web preview|next episode preview|commercials?|tv spots?|promotional videos?|music videos?)\b/i;

const SHORT_CLIP_RE =
  /\b(?:preview|promo|teaser|trailer|spot|cm\d*|pv\d*|opening|ending|op\d*|ed\d*|creditless|menu)\b/i;

const MOVIE_TITLE_RE =
  /(?:\bthe\s+movie\b|\bmovie\s*(?:\d+|[ivx]+|part\s*(?:\d+|[ivx]+))\b|\b(?:gekijouban|feature\s+film|theatrical\s+(?:film|movie|edition|version))\b|(?:^|[\s:-])movie$)/i;

const NON_MOVIE_TITLE_RE =
  /\b(?:home|scary|horror|silent|slasher|snuff|b|bad|good|first|last|new|old)\s+movie\b|\bmovie\s+night\b/i;

/** Lowercased word-preserving form for boundary-safe prefix/suffix title matching. */
export function normalizeTitleWords(title: string): string {
  return title
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/&/g, 'and')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

const RECAP_TITLE_RE =
  /\b(?:recaps?|summary|digest|soushuuhen|soshuhen|clip\s+show|retrospective|total\s+recap|recap\s+special)\b/i;

const RECAP_HALF_TITLE_RE = /^(?:episode\s+|ep\.?\s*)?\d+\.5\b/i;

const RECAP_HALF_NUMBER_RE = /\b(\d+)\.5\b/;

const RECAP_OVERVIEW_RE =
  /\b(?:a\s+recap\s+of|recap\s+of\s+(?:episodes?|the\s+first|season)|recaps?\s+(?:episodes?|the\s+events)|summary\s+of\s+(?:episodes?|the\s+first|season)|summarizes?\s+(?:episodes?|the\s+events)|compilation\s+of\s+(?:episodes?|the\s+first))\b/i;

const OVA_TITLE_RE = /\b(?:ova|oad|oav)\b/i;

function parseIsoDayMs(raw?: string): number | null {
  const day = raw?.trim().slice(0, 10) ?? '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  const ms = Date.parse(`${day}T00:00:00.000Z`);
  return Number.isFinite(ms) ? ms : null;
}

function parseIsoYear(raw?: string): number | null {
  const match = /^(\d{4})\b/.exec(raw?.trim() ?? '');
  return match ? Number(match[1]) : null;
}

function stripAiringHints<T extends ClassifiableEpisode>(
  ep: T
): Omit<T, 'airsBeforeSeason' | 'airsBeforeEpisode' | 'airsAfterSeason'> {
  const { airsBeforeSeason: _bs, airsBeforeEpisode: _be, airsAfterSeason: _as, ...rest } = ep;
  return rest;
}

function medianRuntime(episodes: ClassifiableEpisode[]): number | undefined {
  const known = episodes
    .map((ep) => ep.durationMin ?? 0)
    .filter((min) => min > 0)
    .sort((a, b) => a - b);
  return known.length > 0 ? known[Math.floor(known.length / 2)] : undefined;
}

function isNonEpisodeExtra(ep: ClassifiableEpisode): boolean {
  const title = ep.title.trim();
  const durationMin = ep.durationMin ?? 0;
  if (NO_EPISODE.test(title)) return true;
  if (STANDALONE_OP_ED_RE.test(title)) return true;
  if (EXTRA_DESC_RE.test(title)) return true;
  if (durationMin > 0 && durationMin <= 3 && SHORT_CLIP_RE.test(title)) return true;
  return false;
}

function titlesMatch(rawEp: string, rawMovie: string): boolean {
  const normEp = normalizeTitle(rawEp);
  const normMovie = normalizeTitle(rawMovie);
  if (normEp.length >= 2 && normMovie.length >= 2 && normEp === normMovie) {
    return true;
  }
  const wordsEp = normalizeTitleWords(rawEp);
  const wordsMovie = normalizeTitleWords(rawMovie);
  if (wordsEp.length < 2 || wordsMovie.length < 2) return false;
  const shorter = wordsEp.length <= wordsMovie.length ? wordsEp : wordsMovie;
  const longer = wordsEp.length <= wordsMovie.length ? wordsMovie : wordsEp;
  const isDistinctive = shorter.includes(' ') ? shorter.length >= 6 : shorter.length >= 8;
  if (!isDistinctive) return false;
  return longer.endsWith(` ${shorter}`) || longer.startsWith(`${shorter} `);
}

const GENERIC_TITLE_TOKENS = new Set([
  'part',
  'episode',
  'special',
  'season',
  'movie',
  'film',
  'story',
  'chapter',
  'the',
  'and',
]);

function hasSharedDistinctiveToken(rawEp: string, rawMovie: string): boolean {
  const epTokens = new Set(
    normalizeTitleWords(rawEp)
      .split(' ')
      .filter((t) => t.length >= 4 && !GENERIC_TITLE_TOKENS.has(t))
  );
  if (epTokens.size === 0) return false;
  return normalizeTitleWords(rawMovie)
    .split(' ')
    .some((t) => t.length >= 4 && !GENERIC_TITLE_TOKENS.has(t) && epTokens.has(t));
}

function findMovieMatchedIndices(
  episodes: ClassifiableEpisode[],
  movies: SpecialMovieHint[] | undefined
): Set<number> {
  const matched = new Set<number>();
  if (!movies?.length) return matched;
  const s0Indices: number[] = [];
  for (let i = 0; i < episodes.length; i += 1) {
    if ((episodes[i].season ?? 1) === 0) s0Indices.push(i);
  }
  if (s0Indices.length === 0) return matched;

  for (const movie of movies) {
    const candidateTitles = [movie.title, ...(movie.titles ?? [])].filter(
      (t): t is string => Boolean(t)
    );
    const titleMatches = s0Indices.filter((idx) =>
      candidateTitles.some((raw) => titlesMatch(episodes[idx].title, raw))
    );
    if (titleMatches.length > 0) {
      for (const idx of titleMatches) matched.add(idx);
      continue;
    }
    if (movie.matchByTitle) continue;

    const movieMs = parseIsoDayMs(movie.airDate);
    if (movieMs === null) continue;
    const eligible: { idx: number; diff: number }[] = [];
    for (const idx of s0Indices) {
      const ep = episodes[idx];
      if (OVA_TITLE_RE.test(ep.title)) continue;
      const epMs = parseIsoDayMs(ep.airDate);
      if (epMs === null) continue;
      const diff = Math.abs(epMs - movieMs);
      if (diff <= SAME_DAY_TOLERANCE_MS) eligible.push({ idx, diff });
    }
    if (eligible.length === 0) continue;

    const minDiff = Math.min(...eligible.map((entry) => entry.diff));
    const closest = eligible.filter((entry) => entry.diff === minDiff);
    const tokenMatched = closest.filter((entry) =>
      candidateTitles.some((raw) => hasSharedDistinctiveToken(episodes[entry.idx].title, raw))
    );
    const winners = tokenMatched.length > 0 ? tokenMatched : closest;
    for (const entry of winners) matched.add(entry.idx);
  }
  return matched;
}

function hasExplicitMovieTitle(title: string): boolean {
  return MOVIE_TITLE_RE.test(title) && !NON_MOVIE_TITLE_RE.test(title);
}

function isTheatricalMovie(
  ep: ClassifiableEpisode,
  usualRuntimeMin: number | undefined,
  isHintMatch: boolean
): boolean {
  if (isHintMatch) return true;
  if (!hasExplicitMovieTitle(ep.title)) return false;
  const durationMin = ep.durationMin ?? 0;
  // Seerr Season 0 responses omit episode runtime, so 0 means unknown length
  if (durationMin === 0) return true;
  const minMovieDuration = usualRuntimeMin
    ? Math.max(60, Math.round(usualRuntimeMin * 1.6))
    : 70;
  return durationMin >= minMovieDuration;
}

function isRecapEpisode(ep: ClassifiableEpisode): boolean {
  const title = ep.title.trim();
  if (RECAP_TITLE_RE.test(title)) return true;
  if (RECAP_HALF_TITLE_RE.test(title)) return true;
  if (ep.overview && RECAP_OVERVIEW_RE.test(ep.overview)) return true;
  return false;
}

function buildRegularSeasonMap(episodes: ClassifiableEpisode[]): Map<number, RegularSeasonInfo> {
  const bySeason = new Map<number, RegularSeasonInfo>();
  for (const ep of episodes) {
    const season = ep.season ?? 1;
    if (season <= 0) continue;
    const epNum = ep.number ?? 0;
    let info = bySeason.get(season);
    if (!info) {
      info = { season, maxEpisode: epNum, datedEpisodes: [] };
      bySeason.set(season, info);
    } else if (epNum > info.maxEpisode) {
      info.maxEpisode = epNum;
    }
    const ms = parseIsoDayMs(ep.airDate);
    if (ms !== null) {
      info.datedEpisodes.push({ number: epNum, ms });
    }
  }

  for (const info of bySeason.values()) {
    info.datedEpisodes.sort((a, b) => a.ms - b.ms || a.number - b.number);
    if (info.datedEpisodes.length > 0) {
      info.firstMs = info.datedEpisodes[0].ms;
      info.lastMs = info.datedEpisodes[info.datedEpisodes.length - 1].ms;
      info.firstYear = new Date(info.firstMs).getUTCFullYear();
      info.lastYear = new Date(info.lastMs).getUTCFullYear();
    }
  }
  return bySeason;
}

function placeRecapInSeason(
  ep: ClassifiableEpisode,
  seasonMap: Map<number, RegularSeasonInfo>
): { displaySeason: number; afterEpisode: number } | undefined {
  // Priority 1: explicit Jellyfin/TVDB airing hints
  const beforeSeason = ep.airsBeforeSeason;
  const beforeEpisode = ep.airsBeforeEpisode;
  const afterSeason = ep.airsAfterSeason;

  if (beforeSeason !== undefined && beforeSeason > 0) {
    if (beforeEpisode !== undefined && beforeEpisode > 0) {
      return { displaySeason: beforeSeason, afterEpisode: Math.max(0, beforeEpisode - 1) };
    }
    if (afterSeason !== undefined && afterSeason > 0) {
      const target = seasonMap.get(afterSeason);
      if (target) return { displaySeason: afterSeason, afterEpisode: target.maxEpisode };
    }
  } else if (afterSeason !== undefined && afterSeason > 0) {
    const target = seasonMap.get(afterSeason);
    if (target) return { displaySeason: afterSeason, afterEpisode: target.maxEpisode };
  }

  // Priority 2: airDate interpolation across regular seasons
  const recapMs = parseIsoDayMs(ep.airDate);
  if (recapMs !== null) {
    const datedSeasons = [...seasonMap.values()]
      .filter((s): s is RegularSeasonInfo & { firstMs: number; lastMs: number } =>
        s.firstMs !== undefined && s.lastMs !== undefined
      )
      .sort((a, b) => a.firstMs - b.firstMs || a.season - b.season);

    for (let i = 0; i < datedSeasons.length; i += 1) {
      const current = datedSeasons[i];
      const nextStartMs = datedSeasons[i + 1]?.firstMs ?? Infinity;
      if (
        recapMs >= current.firstMs &&
        recapMs <= current.lastMs + SEASON_END_GRACE_MS &&
        recapMs < nextStartMs
      ) {
        let afterEpisode = 0;
        for (const regEp of current.datedEpisodes) {
          if (regEp.ms <= recapMs && regEp.number > afterEpisode) {
            afterEpisode = regEp.number;
          }
        }
        return { displaySeason: current.season, afterEpisode };
      }
    }
  }

  // Priority 3: fractional episode number in title (e.g. "5.5")
  const fracMatch = RECAP_HALF_NUMBER_RE.exec(ep.title);
  if (fracMatch) {
    const afterEpisode = Number(fracMatch[1]);
    const regularSeasons = [...seasonMap.values()];
    if (regularSeasons.length === 1) {
      return { displaySeason: regularSeasons[0].season, afterEpisode };
    }
    const recapYear = parseIsoYear(ep.airDate);
    if (recapYear !== null) {
      const yearMatches = regularSeasons.filter(
        (s) =>
          s.firstYear !== undefined &&
          s.lastYear !== undefined &&
          s.firstYear <= recapYear &&
          recapYear <= s.lastYear
      );
      if (yearMatches.length === 1) {
        return { displaySeason: yearMatches[0].season, afterEpisode };
      }
      const sized = yearMatches.filter((s) => s.maxEpisode >= afterEpisode);
      if (sized.length === 1) {
        return { displaySeason: sized[0].season, afterEpisode };
      }
    }
  }

  return undefined;
}

/**
 * Classifies Season 0 episodes into extras, theatrical movies, recaps (with optional in-season
 * placement), OVAs, and real specials. Unowned extras and movies are dropped; downloaded ones stay
 * playable so local files are never hidden.
 */
export function classifySpecials<T extends ClassifiableEpisode>(
  episodes: T[],
  context: SpecialsContext = {}
): ClassifiedEpisode<T>[] {
  const regular = episodes.filter((ep) => (ep.season ?? 1) > 0);
  const seasonMap = buildRegularSeasonMap(regular);
  const usualRuntimeMin = context.usualRuntimeMin ?? medianRuntime(regular);
  const movieMatched = findMovieMatchedIndices(episodes, context.movies);

  const out: ClassifiedEpisode<T>[] = [];
  for (let i = 0; i < episodes.length; i += 1) {
    const ep = episodes[i];
    const cleaned = stripAiringHints(ep);
    if ((ep.season ?? 1) !== 0) {
      out.push(cleaned);
      continue;
    }

    if (isNonEpisodeExtra(ep)) {
      if (ep.downloaded === true) {
        out.push({ ...cleaned, specialKind: 'special' });
      }
      continue;
    }

    if (isTheatricalMovie(ep, usualRuntimeMin, movieMatched.has(i))) {
      if (ep.downloaded === true) {
        out.push({ ...cleaned, specialKind: 'movie' });
      }
      continue;
    }

    if (isRecapEpisode(ep)) {
      const placement = placeRecapInSeason(ep, seasonMap);
      out.push({
        ...cleaned,
        specialKind: 'recap',
        ...(placement ? placement : {}),
      });
      continue;
    }

    const specialKind: SpecialKind = OVA_TITLE_RE.test(ep.title) ? 'ova' : 'special';
    out.push({ ...cleaned, specialKind });
  }
  return out;
}

/** True when at least one Season 0 episode belongs in the standalone Specials section. */
export function hasStandaloneSpecials(
  episodes: { season?: number; displaySeason?: number }[]
): boolean {
  return episodes.some((ep) => (ep.season ?? 1) === 0 && ep.displaySeason === undefined);
}
