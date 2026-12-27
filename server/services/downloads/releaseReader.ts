import { isDeepStrictEqual } from 'node:util';
import type { ArrEpisode, ParsedRelease, TitleInfo } from './arrTitles.js';
import type { IndexerResult } from './prowlarrClient.js';
import {
  findKnownTitles,
  findNamedSeason,
  normalizeTitle,
  readEpisodeRange,
  readGroup,
  readLanguage,
  readResolution,
  readSeasonRange,
  readSource,
  ReleaseAudio,
  ReleaseSource,
  ReleaseSubtitles,
  Resolution,
  stripKnownTitles,
  withoutAddedSeason,
} from './releaseName.js';
import { readSpecial, Special } from './specials.js';

const NOT_A_VIDEO =
  /\b(?:nc(?:op|ed)|creditless|menus?|pv|trailers?|teasers?|ost|soundtracks?|manga|artbooks?|light novels?|scans?|lyrics|bdmv|iso|specials?|ova|oad|sp\d+|s\d+eova)\b/i;

const OVA_WORDS = /\b(?:specials?|ova|oad)\b/gi;

/** "S01 - Some Name": the season was added by Prowlarr and the name can be a film. */
const NAMED_PART = /\bS01\s+-\s+\p{L}{3,}/iu;

/** Null for movies, "all" for one release with every season of a series. */
export type SeasonChoice = number | 'all' | null;

export interface Release {
  id: string;
  title: string;
  indexer: string;
  sizeGB: number;
  seeders: number;
  /** When the site got it, null when the site does not say. */
  uploadedAt: string | null;
  resolution: Resolution | null;
  source: ReleaseSource | null;
  group: string | null;
  audio: ReleaseAudio;
  subtitles: ReleaseSubtitles;
  burnedIn: boolean;
  /** Empty for movies. */
  seasons: number[];
  /** Null when it holds whole seasons. */
  episodes: number[] | null;
  /** False when the name does not really say which season it is. The files decide then. */
  confirmed: boolean;
  /** About how many videos there are, when it holds more than the wanted specials. */
  packSize?: number;
}

interface Contents {
  seasons: number[];
  episodes: number[] | null;
  confirmed: boolean;
  packSize?: number;
}

/** Reads one search result. Answers null when it belongs to another title or holds no video. */
export function readRelease(
  result: IndexerResult,
  parsed: ParsedRelease,
  info: TitleInfo,
  specials?: Special[]
): Release | null {
  const contents = specials
    ? readSpecialContents(result.title, parsed, info, specials)
    : readContents(result.title, parsed, info);
  if (!contents) return null;
  return {
    id: (result.infoHash ?? result.guid).toLowerCase(),
    title: result.title,
    indexer: result.indexer,
    sizeGB: Number((result.size / 1024 ** 3).toFixed(2)),
    seeders: result.seeders ?? 0,
    uploadedAt: readDate(result.publishDate),
    resolution: readResolution(result.title),
    source: readSource(result.title),
    group: readGroup(result.title),
    ...readLanguage(result.title, result.categories, info),
    ...contents,
  };
}

function readDate(value: string | undefined): string | null {
  const time = value ? Date.parse(value) : NaN;
  return Number.isNaN(time) ? null : new Date(time).toISOString();
}

function readSpecialContents(
  name: string,
  parsed: ParsedRelease,
  info: TitleInfo,
  specials: Special[]
): Contents | null {
  if (hasMismatchedSeriesYear(name, info)) return null;
  const found = specials.flatMap((special) => {
    const contents = readSpecial(name, parsed, info, special);
    return contents ? [{ ...contents, number: special.episode.episodeNumber }] : [];
  });
  if (found.length === 0) return null;
  // What it surely holds counts, and the rest only when nothing is sure
  const sure = found.filter((f) => f.confirmed);
  const held = sure.length > 0 ? sure : found;
  const packSize = Math.max(...held.map((f) => f.packSize ?? 1));
  return {
    seasons: [0],
    episodes: held.map((f) => f.number),
    confirmed: sure.length > 0,
    ...(packSize > 1 ? { packSize } : {}),
  };
}

/** Such words belong to extras, unless the title itself is an OVA. */
function holdsNoVideo(remainder: string, info: TitleInfo): boolean {
  return NOT_A_VIDEO.test(info.isOva ? remainder.replace(OVA_WORDS, ' ') : remainder);
}

/** Reads what a release or a file holds. Answers null when it belongs to another title. */
export function readContents(name: string, parsed: ParsedRelease, info: TitleInfo): Contents | null {
  return info.source === 'radarr' ? readMovie(name, parsed, info) : readEpisodes(name, parsed, info);
}

const YEAR_TOKEN = /\b(19\d{2}|20\d{2})\b(?!\s*[x×]|p)/g;
const SERIES_PREFIX_STOP =
  /\b(?:S\d{1,2}(?:E\d{1,3})?|Season[ ._-]*\d+|2160p|1080p|720p|576p|480p|4k|uhd|blu-?ray|bdrip|brrip|web-?dl|webrip|hdtv|dvdrip|remux|x264|x265|h\.?264|h\.?265|hevc|av1|xvid)\b/i;

/**
 * Checks whether a series release or filename explicitly carries a show year (e.g. a 2019 reboot)
 * that falls outside the target series' own premiere and episode air years.
 */
export function hasMismatchedSeriesYear(name: string, info: TitleInfo): boolean {
  const validYears = new Set<number>();
  if (info.year > 0) validYears.add(info.year);
  for (const ep of info.episodes) {
    const raw = ep.airDate || ep.airDateUtc || '';
    const m = /^(\d{4})/.exec(raw);
    if (m) validYears.add(Number(m[1]));
  }
  for (const n of info.names) {
    for (const m of n.title.matchAll(YEAR_TOKEN)) validYears.add(Number(m[1]));
  }
  if (validYears.size === 0) return false;

  const stop = SERIES_PREFIX_STOP.exec(name);
  const prefix = stop ? name.slice(0, stop.index) : name;
  const found = [...prefix.matchAll(YEAR_TOKEN)].map((m) => Number(m[1]));
  if (found.length === 0) return false;
  return !found.some((y) => validYears.has(y));
}

function readMovie(fullName: string, parsed: ParsedRelease, info: TitleInfo): Contents | null {
  const name = withoutAddedSeason(fullName);
  const known = new Set(info.names.map((n) => normalizeTitle(n.title)));
  const isParsedTitle = parsed.parsedMovieInfo?.movieTitles?.some((t) => known.has(normalizeTitle(t)));
  if (!isParsedTitle && findKnownTitles(name, info.names).length === 0) return null;
  const remainder = stripKnownTitles(name, info.names);
  if (/\bS\d{1,2}(?:E\d+)?\b/i.test(remainder) || holdsNoVideo(remainder, info)) return null;

  const years = [...remainder.matchAll(YEAR_TOKEN)].map((m) => Number(m[1]));
  if (years.length > 0 && !years.includes(info.year)) return null;
  return { seasons: [], episodes: null, confirmed: years.length > 0 };
}

function readEpisodes(name: string, parsed: ParsedRelease, info: TitleInfo): Contents | null {
  if (parsed.series && parsed.series.id !== info.arrId) return null;
  if (hasMismatchedSeriesYear(name, info)) return null;
  const titles = findKnownTitles(name, info.names);
  const ownSeason = findNamedSeason(name, info.names);
  if (!parsed.series && titles.length === 0 && ownSeason === null) {
    const read = normalizeTitle(parsed.parsedEpisodeInfo?.seriesTitle ?? '');
    const known = info.names.find((n) => normalizeTitle(n.title) === read);
    if (!read || !known) return null;
    titles.push(known);
  }
  const remainder = stripKnownTitles(name, info.names);
  if (holdsNoVideo(remainder, info) && !/\+/.test(remainder)) return null;

  const named = [...new Set(titles.flatMap((t) => (t.season ? [t.season] : [])))].sort((a, b) => a - b);
  const realSeasons = new Set(info.episodes.filter((e) => e.seasonNumber > 0).map((e) => e.seasonNumber));
  const rawRange = readSeasonRange(name);
  const maxSeason = realSeasons.size > 0 ? Math.max(...realSeasons) : Infinity;
  const range =
    realSeasons.size === 0
      ? rawRange
      : rawRange.every((s) => s <= maxSeason)
        ? rawRange.filter((s) => realSeasons.has(s))
        : [];
  if (range.length > 1) return { seasons: range, episodes: null, confirmed: true };
  if (named.length > 1) return { seasons: named, episodes: null, confirmed: true };

  if (ownSeason !== null) return readInSeason(name, ownSeason, info.episodes);

  // "S3-01-12" is season 3, but Sonarr reads season 1 episode 12
  const dashed = /\bS(\d{1,2})-(\d{2})-(\d{2})\b/i.exec(name);
  if (dashed) {
    const [season, from, to] = dashed.slice(1).map(Number);
    const found = info.episodes.filter(
      (e) => e.seasonNumber === season && e.episodeNumber >= from && e.episodeNumber <= to
    );
    return found.length > 0 ? contentsOf(found, info.episodes, true) : null;
  }

  const matched = parsed.episodes?.filter((e) => e.seasonNumber > 0) ?? [];
  const isVolume = /\bvol(?:ume)?s?[ ._]*\d/i.test(name);
  // "S01 - E50" and "S03 - 01 (480p)" look like a whole season to Sonarr
  const single =
    parsed.parsedEpisodeInfo?.fullSeason && /\s-\s+(?:E\d|\d{1,3}(?:v\d)?\s*(?=[[(]|$))/i.test(name)
      ? readEpisodeNumber(name)
      : null;
  const episode = single !== null && matched.find((e) => e.episodeNumber === single);
  if (episode) return contentsOf([episode], info.episodes, true);

  const isWholeFirstSeason =
    /\bS01\b(?!\s*E\d)/i.test(name) && !/\bS0?1\b.*\bS0?1\b/i.test(name) && named.length === 0;
  const absolute = isWholeFirstSeason ? readAbsoluteRange(name, info.episodes) : null;
  if (absolute) return contentsOf(absolute, info.episodes, true);
  if (matched.length > 0) {
    // "S01.(1-5)" or "S02 (01-12)" is a part of the season, but Sonarr answers with all of it
    const isFullSeasonTag =
      isWholeFirstSeason ||
      (Boolean(parsed.parsedEpisodeInfo?.fullSeason) && /\bS\d{1,2}\b(?!\s*E\d)/i.test(name));
    const range = isFullSeasonTag ? readEpisodeRange(name) : null;
    const inRange = matched.filter(
      (e) => !range || (e.episodeNumber >= range[0] && e.episodeNumber <= range[1])
    );
    const several = info.episodes.some((e) => e.seasonNumber > 1);
    // A season that Prowlarr added stands between spaces, ".S01." was there from the start
    const guessed =
      isWholeFirstSeason &&
      several &&
      /\sS01(?=\s|$)/.test(name) &&
      Boolean(parsed.parsedEpisodeInfo?.fullSeason);
    return contentsOf(
      inRange.length > 0 ? inRange : matched,
      info.episodes,
      !guessed && !isVolume && !NAMED_PART.test(name)
    );
  }
  return readWithoutSonarr(name, named[0], info.episodes);
}

/** "S01 (25-47)": the season was added by Prowlarr and the numbers count through all seasons. */
function readAbsoluteRange(name: string, episodes: ArrEpisode[]): ArrEpisode[] | null {
  const range = readEpisodeRange(name);
  if (!range) return null;
  const first = episodes.filter((e) => e.seasonNumber === 1).length;
  if (range[1] <= first) return null;
  const found = episodes.filter(
    (e) => e.absoluteEpisodeNumber && e.absoluteEpisodeNumber >= range[0] && e.absoluteEpisodeNumber <= range[1]
  );
  return found.length > 0 ? found : null;
}

/** For names that say the season in words, next to a season number that means something else. */
function readInSeason(name: string, season: number, episodes: ArrEpisode[]): Contents | null {
  const range = readEpisodeRange(name);
  const single = readEpisodeNumber(name);
  if (!range && single === null) return { seasons: [season], episodes: null, confirmed: true };

  const [from, to] = range ?? [single!, single!];
  const inSeason = episodes.filter((e) => e.seasonNumber === season);
  const between = (n: number | undefined) => n !== undefined && n >= from && n <= to;
  const found = inSeason.filter((e) => between(e.episodeNumber));
  if (found.length > 0) return contentsOf(found, episodes, true);
  const absolute = inSeason.filter((e) => between(e.absoluteEpisodeNumber));
  return absolute.length > 0 ? contentsOf(absolute, episodes, true) : null;
}

function readEpisodeNumber(name: string): number | null {
  const text = name.replace(/_/g, ' ');
  const number =
    /\b(?:S\d{1,2}\s*)?E(\d{1,3})\b/i.exec(text)?.[1] ??
    /\s-\s(\d{1,4})(?:v\d)?(?=[\s[(.]|$)/i.exec(text)?.[1];
  return number ? Number(number) : null;
}

/** For names Sonarr cannot read, although the title is known from another service. */
function readWithoutSonarr(
  name: string,
  namedSeason: number | undefined,
  episodes: ArrEpisode[]
): Contents | null {
  const text = name.replace(/_/g, ' ');
  const written =
    /\bS(\d{1,2})(?:\s*E(\d{1,3}))?/i.exec(text) ??
    /\b(?:season\s*(\d{1,2})|(\d)(?:st|nd|rd|th)\s+season)\b/i.exec(text);
  const number = readEpisodeNumber(name);
  const seasonInName = written && !(written[0].toUpperCase() === 'S01' && number === null)
    ? Number(written[1] ?? written[2])
    : undefined;
  const season = seasonInName && (namedSeason ?? 1) === 1 ? seasonInName : namedSeason;

  const range = number === null && readEpisodeRange(name);
  if (range) {
    const key = season ? 'episodeNumber' : 'absoluteEpisodeNumber';
    const found = episodes.filter(
      (e) => (!season || e.seasonNumber === season) && e[key]! >= range[0] && e[key]! <= range[1]
    );
    if (found.length > 0) return contentsOf(found, episodes, true);
  }
  if (number === null) {
    const numbers = new Set(episodes.filter((e) => e.seasonNumber > 0).map((e) => e.seasonNumber));
    const only = numbers.size === 1 ? [...numbers][0] : undefined;
    return {
      seasons: [season ?? only ?? 1],
      episodes: null,
      confirmed: Boolean(season ?? only) && !NAMED_PART.test(text),
    };
  }
  const found = episodes.find((e) =>
    season && season > 0
      ? e.seasonNumber === season && e.episodeNumber === number
      : (e.absoluteEpisodeNumber ?? e.episodeNumber) === number && e.seasonNumber > 0
  );
  return found ? contentsOf([found], episodes, true) : null;
}

function contentsOf(
  found: { seasonNumber: number; episodeNumber: number }[],
  all: ArrEpisode[],
  confirmed: boolean
): Contents {
  const seasons = [...new Set(found.map((e) => e.seasonNumber))].sort((a, b) => a - b);
  const numbers = found.map((e) => e.episodeNumber).sort((a, b) => a - b);
  const aired = all.filter((e) => e.seasonNumber === seasons[0] && hasAired(e)).map((e) => e.episodeNumber);
  const isWhole =
    seasons.length > 1 ||
    isDeepStrictEqual(numbers, aired.sort((a, b) => a - b)) ||
    (aired.length > 0 && aired.every((n) => numbers.includes(n)));
  return { seasons, episodes: isWhole && numbers.length > 1 ? null : numbers, confirmed };
}

/** The seasons that a release has to hold to count as all of them. Specials do not count. */
export function listAiredSeasons(episodes: ArrEpisode[]): number[] {
  const aired = episodes.filter((e) => e.seasonNumber > 0 && hasAired(e));
  return [...new Set(aired.map((e) => e.seasonNumber))].sort((a, b) => a - b);
}

/** For "all", the name has to list every season. "Complete Series" often leaves some out. */
export function holdsSeason(release: Release, season: SeasonChoice, info: TitleInfo): boolean {
  if (season === null) return true;
  if (season !== 'all') return release.seasons.includes(season);
  return (
    release.confirmed &&
    release.episodes === null &&
    release.seasons.length > 1 &&
    listAiredSeasons(info.episodes).every((s) => release.seasons.includes(s))
  );
}

export function hasAired(episode: ArrEpisode): boolean {
  return Boolean(episode.airDateUtc) && Date.parse(episode.airDateUtc!) <= Date.now();
}
