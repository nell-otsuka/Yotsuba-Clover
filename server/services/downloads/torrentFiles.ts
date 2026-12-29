import { GB } from '../../utils/bytes.js';
import { mapLimit } from '../../utils/mapLimit.js';
import type { QbitFileDto } from '../qbitClient.js';
import type { ArrEpisode, ArrTitles, ParsedRelease, TitleInfo } from './arrTitles.js';
import { formatGB } from './releaseRanking.js';
import { findKnownTitles, normalizeTitle, stripKnownTitles } from './releaseName.js';
import type { KnownTitle } from './releaseName.js';
import { placeFilesInParts } from './seasonParts.js';
import { findSpecialFile } from './specials.js';
import type { Special } from './specials.js';
import { hasMismatchedSeriesYear, readContents } from './releaseReader.js';
import type { Release } from './releaseReader.js';
import type { Contents } from './releaseEpisodeReader.js';

const VIDEO = /\.(?:mkv|mp4|avi|m4v|ts|m2ts|mov|wmv|webm|ogm)$/i;
const SUBTITLE = /\.(?:ass|ssa|srt|sup|sub|idx|vtt)$/i;
const EXTRA =
  /(?:^|[\s_.([/-])(?:sample|nc(?:op|ed)|creditless|menu|trailer|teaser|preview|pv|cm|promo|interview|commentary only)\d*(?=[\s_.)\]v-]|$)|(?:^|\/)(?:extras?|bonus|featurettes?|specials?|sps?|trailers?|samples?|nc|creditless)\//i;
const MOVIE = /\b(?:movie|film|gekijou-?ban)\b|劇場版/i;
const FEATURE_MIN_BYTES = 25 * 1024 ** 2;
const GENERIC_FEATURE_STEM = /^(?:\d{3,6}|movie|feature|main)$/i;
const YEAR_TOKEN = /\b(19\d{2}|20\d{2})\b(?!\s*[x×]|p)/g;
const PARSE_AT_ONCE = 6;

export interface WantedFile {
  index: number;
  /** Path inside the torrent. */
  path: string;
  sizeBytes: number;
  /** Empty for movies. */
  episodeIds: number[];
  episodes: number[];
}

export interface FileMatch {
  files: WantedFile[];
  subtitleIndexes: number[];
  /** Videos that are no known episode. */
  unknown: QbitFileDto[];
  /** What the torrent holds instead, when nothing fits. */
  contains: string;
}

export interface FileRequest {
  info: TitleInfo;
  /** Null for movies. */
  season: number | null;
  episodeIds: Set<number>;
  /** The specials that are wanted, when the season is 0. */
  specials?: Special[];
  release: Pick<Release, 'title' | 'seasons' | 'confirmed'>;
}

/** Reads what is really inside a torrent, because the name of a release can be wrong. */
export async function matchFiles(
  files: QbitFileDto[],
  request: FileRequest,
  titles: Pick<ArrTitles, 'parse'>
): Promise<FileMatch> {
  const all = files.filter((f) => VIDEO.test(f.name));
  const videos = request.specials
    ? all
    : all.filter((f) => !isExtraPath(f.name, request.info.names));
  const matched = request.specials
    ? await matchSpecials(videos, request, request.specials, titles)
    : request.season === null
      ? matchMovie(videos, await parseAll(videos, request.info, titles), request.info)
      : await matchEpisodes(videos, request, titles);

  const subtitles = files.filter(
    (f) =>
      SUBTITLE.test(f.name) &&
      (request.season === null
        ? matched.files.length > 0
        : matched.files.some((video) => matchesSubtitle(f.name, video.path)))
  );
  return { ...matched, subtitleIndexes: subtitles.map((f) => f.index) };
}

function isExtraPath(filePath: string, known: KnownTitle[]): boolean {
  const parts = filePath.split('/');
  const cleaned = parts.map((segment, index) => {
    const isFile = index === parts.length - 1;
    const text = isFile ? segment.replace(/\.\w{2,4}$/, '') : segment;
    const stripped = stripKnownTitles(text, known);
    return isFile ? `${stripped}${segment.slice(text.length)}` : stripped;
  });
  return EXTRA.test(cleaned.join('/'));
}

function matchesSubtitle(subPath: string, videoPath: string): boolean {
  const videoParts = videoPath.toLowerCase().split('/');
  videoParts.pop();
  const videoDir = videoParts.join('/');
  const stem = stemOf(videoPath).toLowerCase();
  if (!stem) return false;

  const subParts = subPath.toLowerCase().split('/');
  const subFile = subParts.pop()!;
  const subDir = subParts.join('/');
  const subStem = subFile.replace(/\.\w{2,4}$/, '');

  const sameOrChild = subDir === videoDir || (videoDir ? subDir.startsWith(`${videoDir}/`) : subDir.length > 0);
  const inSubsRoot = subParts.some((seg) => /^(?:subs?|subtitles?)$/i.test(seg));
  if (!sameOrChild && !inSubsRoot) return false;

  if (subStem === stem) return true;
  if (subStem.startsWith(stem)) {
    const rest = subStem.slice(stem.length);
    if (/^[._ ([-]/i.test(rest) && !/^-\s*\d/.test(rest)) return true;
  }
  return subParts.includes(stem);
}

async function matchSpecials(
  videos: QbitFileDto[],
  { info, release }: FileRequest,
  specials: Special[],
  titles: Pick<ArrTitles, 'parse'>
): Promise<Omit<FileMatch, 'subtitleIndexes'>> {
  const parsed = await parseAll(videos, info, titles);
  const found = specials.flatMap(({ episode, ...names }) => {
    const special = { episode, ...names };
    const file = findSpecialFile(videos, parsed, info, special, release.title, release.confirmed);
    return file ? [{ file, episode: special.episode }] : [];
  });
  // A file that fits more than one of them is surely none
  const sure = found.filter(({ file }) => found.filter((f) => f.file === file).length === 1);
  const isKnown = (video: QbitFileDto) =>
    sure.some(({ file }) => file === video) ||
    isExtraPath(video.name, info.names) ||
    readFileEpisodes(video.name, parsed.get(video.index), info, release).length > 0;
  return {
    files: sure.map(({ file, episode }) => ({
      index: file.index,
      path: file.name,
      sizeBytes: file.size,
      episodeIds: [episode.id],
      episodes: [episode.episodeNumber],
    })),
    unknown: videos.filter((video) => !isKnown(video)),
    contains: '',
  };
}

async function matchEpisodes(
  videos: QbitFileDto[],
  { info, season, episodeIds, release }: FileRequest,
  titles: Pick<ArrTitles, 'parse'>
): Promise<Omit<FileMatch, 'subtitleIndexes'>> {
  const parsed = await parseAll(videos, info, titles);
  const byEpisode = new Map<number, WantedFile>();
  const found = new Set<number>();
  const unknown: QbitFileDto[] = [];
  const restarted = new Set(
    videos.flatMap((v) => findRestartedSeason(v.name, parsed.get(v.index), info, release) ?? [])
  );
  const read = new Map(
    videos.map((v) => [v, readFileEpisodes(v.name, parsed.get(v.index), info, release, restarted)])
  );
  for (const [video, episodes] of placeFilesInParts(read, info, release)) {
    if (episodes.length === 0) unknown.push(video);
    episodes.forEach((e) => found.add(e.seasonNumber));
    const inSeason = episodes.filter((e) => e.seasonNumber === season);
    if (inSeason.length === 0 || !inSeason.some((e) => episodeIds.has(e.id))) continue;
    const file: WantedFile = {
      index: video.index,
      path: video.name,
      sizeBytes: video.size,
      episodeIds: inSeason.map((e) => e.id),
      episodes: inSeason.map((e) => e.episodeNumber),
    };
    // Two versions of an episode: keep the higher per-episode size for each episode independently
    const sizePerEpisode = file.sizeBytes / file.episodeIds.length;
    for (const id of file.episodeIds) {
      const other = byEpisode.get(id);
      const otherSizePerEpisode = other ? other.sizeBytes / other.episodeIds.length : -1;
      if (!other || otherSizePerEpisode < sizePerEpisode) {
        byEpisode.set(id, file);
      }
    }
  }
  return {
    files: [...new Set(byEpisode.values())],
    unknown,
    contains: describeSeasons([...found]),
  };
}

function hasExplicitSeasonMarker(name: string, releaseTitle: string, info: TitleInfo): boolean {
  if (/\bS\d{1,2}(?:\s*-\s*\d|\s*E\d)|\bseason\s*\d|\d(?:nd|rd|th)\s+season/i.test(name.replace(/_/g, ' '))) {
    return true;
  }
  // A season title that the release does not mention shows that the release has the wrong name
  const inRelease = findKnownTitles(releaseTitle, info.names);
  return findKnownTitles(name, info.names).some((t) => t.season !== null && !inRelease.includes(t));
}

interface FileContext {
  name: string;
  /** What the folder or the release says. */
  season: number | null;
  contents: Contents | null;
}

/**
 * "Season 3/Title - 01": the number counts from the start of the season, not of the series. One
 * file shows it for all, since "13" can be both after a season of 12.
 */
function findRestartedSeason(
  path: string,
  parsed: ParsedRelease | undefined,
  info: TitleInfo,
  release: FileRequest['release']
): number | null {
  const file = readFileContext(path, parsed, info, release);
  if (!file?.contents?.episodes || file.season === null) return null;
  const { name, season, contents } = file;
  if (contents.seasons[0] === season || hasExplicitSeasonMarker(name, release.title, info)) return null;
  return episodesOf(info, season, readNumbers(name)).length > 0 ? season : null;
}

function resolveUnparsedFileEpisodes(
  name: string,
  parsed: ParsedRelease | undefined,
  season: number | null,
  info: TitleInfo
): ArrEpisode[] {
  if (MOVIE.test(name)) return [];
  // Another series in the same collection. A release of one season holds only that season.
  if (season === null && parsed?.parsedEpisodeInfo?.seriesTitle) return [];

  const explicit = /\bS(\d{1,2})[ ._-]*E(\d{1,3})(?:[ ._-]*E(\d{1,3}))?/i.exec(name);
  if (explicit) {
    const numbers = [explicit[2], explicit[3]].filter(Boolean).map(Number);
    return episodesOf(info, Number(explicit[1]), numbers);
  }
  const numbers = readNumbers(name);
  if (numbers.length === 0) return [];
  if (season !== null) return episodesOf(info, season, numbers);
  return info.episodes.filter(
    (e) => e.seasonNumber > 0 && numbers.includes(e.absoluteEpisodeNumber ?? e.episodeNumber)
  );
}

function readFileContext(
  path: string,
  parsed: ParsedRelease | undefined,
  info: TitleInfo,
  release: FileRequest['release']
): FileContext | null {
  const name = stemOf(path);
  if (parsed?.series && parsed.series.id !== info.arrId) return null;
  if (hasMismatchedSeriesYear(name, info) || hasMismatchedSeriesYear(path.split('/')[0] ?? '', info)) {
    return null;
  }
  const namedSeason = release.confirmed && release.seasons.length === 1 ? release.seasons[0] : null;
  const folder = /(?:^|\/)(?:season|s)[ ._]*(\d{1,2})(?=[\s/._)([-]|$)[^/]*\//i.exec(path);
  const season = (folder ? Number(folder[1]) : null) ?? namedSeason;
  return { name, season, contents: parsed ? readContents(name, parsed, info) : null };
}

/** Answers the episodes in a file, or nothing when it is not an episode of this series. */
function readFileEpisodes(
  path: string,
  parsed: ParsedRelease | undefined,
  info: TitleInfo,
  release: FileRequest['release'],
  restarted = new Set<number>()
): ArrEpisode[] {
  const file = readFileContext(path, parsed, info, release);
  if (!file) return [];
  const { name, season, contents } = file;
  if (!contents) return resolveUnparsedFileEpisodes(name, parsed, season, info);
  if (!contents.episodes) return [];
  const isRestarted =
    season !== null && restarted.has(season) && !hasExplicitSeasonMarker(name, release.title, info);
  const found = isRestarted ? episodesOf(info, season, readNumbers(name)) : [];
  return found.length > 0 ? found : episodesOf(info, contents.seasons[0], contents.episodes);
}

function readNumbers(name: string): number[] {
  const text = name
    .replace(/_/g, ' ')
    .replace(/\[[^\]]*\]|\([^)]*\)/g, (part) => (/^[[(]\d{1,3}[\])]$/.test(part) ? ` ${part} ` : ' '));
  const match =
    /(?:\bE(?:p(?:isode)?)?[ .]*|\s-\s*|^\s*#?|[[(])(\d{1,3})(?:v\d)?(?=[\s.\])-]|$)/i.exec(text) ??
    /\s(\d{1,3})(?:v\d)?\s*$/.exec(text);
  return match ? [Number(match[1])] : [];
}

function matchMovie(
  videos: QbitFileDto[],
  parsed: Map<number, ParsedRelease>,
  info: TitleInfo
): Omit<FileMatch, 'subtitleIndexes'> {
  const features = videos
    .filter((v) => v.size >= FEATURE_MIN_BYTES)
    .sort((a, b) => b.size - a.size);
  const ofThisMovie = features.filter((v) => {
    const result = parsed.get(v.index);
    return result && readContents(stemOf(v.name), result, info) !== null;
  });
  let file = ofThisMovie[0];
  if (!file && features.length === 1) {
    const [only] = features;
    const stem = stemOf(only.name);
    const result = parsed.get(only.index);
    const remainder = stripKnownTitles(stem, info.names);
    const years = [...remainder.matchAll(YEAR_TOKEN)].map((m) => Number(m[1]));
    const wrongYear = years.length > 0 && info.year > 0 && !years.includes(info.year);
    const known = new Set(info.names.map((n) => normalizeTitle(n.title)));
    const parsedTitles = result?.parsedMovieInfo?.movieTitles ?? [];
    const wrongTitle =
      parsedTitles.length > 0 && !parsedTitles.some((t) => known.has(normalizeTitle(t)));
    if (!wrongYear && !wrongTitle && GENERIC_FEATURE_STEM.test(stem)) {
      file = only;
    }
  }
  return {
    files: file
      ? [{ index: file.index, path: file.name, sizeBytes: file.size, episodeIds: [], episodes: [] }]
      : [],
    unknown: [],
    contains:
      features.length > 1
        ? `${features.length} other movies`
        : features.length === 1
          ? 'a different movie'
          : videos.length > 0
            ? `only a short video of ${formatGB(videos[0].size / GB)}`
            : 'no video',
  };
}

async function parseAll(
  videos: QbitFileDto[],
  info: TitleInfo,
  titles: Pick<ArrTitles, 'parse'>
): Promise<Map<number, ParsedRelease>> {
  const parsed = new Map<number, ParsedRelease>();
  await mapLimit(videos, PARSE_AT_ONCE, async (video) => {
    const name = video.name.split('/').pop()!;
    parsed.set(video.index, await titles.parse(info.source, name));
  });
  return parsed;
}

function episodesOf(info: TitleInfo, season: number, numbers: number[]): ArrEpisode[] {
  return info.episodes.filter((e) => e.seasonNumber === season && numbers.includes(e.episodeNumber));
}

function stemOf(path: string): string {
  return path.split('/').pop()!.replace(/\.\w{2,4}$/, '');
}

function describeSeasons(seasons: number[]): string {
  const sorted = seasons.sort((a, b) => a - b);
  if (sorted.length === 0) return 'no episodes of this series';
  return sorted.length === 1 ? `Season ${sorted[0]}` : `Seasons ${sorted.join(', ')}`;
}
