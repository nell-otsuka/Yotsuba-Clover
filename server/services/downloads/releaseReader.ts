import { toGB } from '../../utils/bytes.js';
import type { ArrEpisode, ParsedRelease, TitleInfo } from './arrTitles.js';
import type { IndexerResult } from './prowlarrClient.js';
import {
  hasAired,
  hasMismatchedSeriesYear,
  holdsNoVideo,
  readEpisodes,
  YEAR_TOKEN,
} from './releaseEpisodeReader.js';
import type { Contents } from './releaseEpisodeReader.js';
import {
  findKnownTitles,
  normalizeTitle,
  readEpisodeRange,
  readGroup,
  readLanguage,
  readResolution,
  readSource,
  stripKnownTitles,
  withoutAddedSeason,
} from './releaseName.js';
import type {
  ReleaseAudio,
  ReleaseSource,
  ReleaseSubtitles,
  Resolution,
} from './releaseName.js';
import { findNamedPart, numberInPart } from './seasonParts.js';
import { readSpecial } from './specials.js';
import type { Special } from './specials.js';

export { hasAired, hasMismatchedSeriesYear };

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

/** Reads one search result. Answers null when it belongs to another title or holds no video. */
export function readRelease(
  result: IndexerResult,
  parsed: ParsedRelease,
  info: TitleInfo,
  specials?: Special[]
): Release | null {
  const contents = specials
    ? readSpecialContents(result.title, parsed, info, specials)
    : placeInPart(result.title, readContents(result.title, parsed, info), info);
  if (!contents) return null;
  return {
    id: (result.infoHash ?? result.guid).toLowerCase(),
    title: result.title,
    indexer: result.indexer,
    sizeGB: toGB(result.size),
    seeders: result.seeders ?? 0,
    uploadedAt: readDate(result.publishDate),
    resolution: readResolution(result.title),
    source: readSource(result.title),
    group: readGroup(result.title),
    ...readLanguage(result.title, result.categories, info),
    ...contents,
  };
}

/** "Season 2 Part 2 - 05" is not episode 5 of the season, and a pack of it is not the whole season. */
function placeInPart(name: string, contents: Contents | null, info: TitleInfo): Contents | null {
  if (!contents || contents.seasons.length !== 1) return contents;
  const [season] = contents.seasons;
  const part = findNamedPart(name, season, info);
  if (!part) return contents;
  if (part === 'unknown') {
    // Numbers of the later half of a season cannot have started from 1 again
    const length = info.episodes.filter((e) => e.seasonNumber === season).length;
    const goesOn = contents.episodes !== null && Math.min(...contents.episodes) > length / 2;
    return goesOn ? contents : { ...contents, confirmed: false };
  }
  if (contents.episodes) {
    const episodes = numberInPart(contents.episodes, part);
    return episodes ? { ...contents, episodes } : { ...contents, confirmed: false };
  }
  if (readEpisodeRange(name)) return contents;
  const episodes = info.episodes.filter(
    (e) => e.seasonNumber === season && e.episodeNumber >= part.from && e.episodeNumber <= part.to
  );
  const aired = episodes.filter(hasAired);
  const isSeason = !info.episodes.some((e) => e.seasonNumber === season && !episodes.includes(e));
  return isSeason ? contents : { ...contents, episodes: aired.map((e) => e.episodeNumber) };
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

/** Reads what a release or a file holds. Answers null when it belongs to another title. */
export function readContents(name: string, parsed: ParsedRelease, info: TitleInfo): Contents | null {
  return info.source === 'radarr' ? readMovie(name, parsed, info) : readEpisodes(name, parsed, info);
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
