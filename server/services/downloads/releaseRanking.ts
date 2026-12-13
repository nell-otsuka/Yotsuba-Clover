import { ArrEpisode } from './arrTitles.js';
import { Release } from './releaseReader.js';

/** Custom formats use scores like -10000 for releases that should be avoided. */
const UNWANTED_SCORE = -1000;
/** Space that has to stay free after a download. */
export const DISK_RESERVE_GB = 2;
/** Above this, a release goes below every normal-sized one, however many seeders it has. */
const MAX_EPISODE_GB = 10;
const MAX_MOVIE_GB = 40;

export type ReleaseProblem =
  | 'quality'
  | 'dubbed'
  | 'burnedIn'
  | 'noEnglishSubtitles'
  | 'unknownSubtitles'
  | 'fewSeeders'
  | 'tooBig'
  | 'moreThanSeason'
  | 'unconfirmed';

/** With one of these, a release is never chosen automatically. */
const BLOCKING: ReleaseProblem[] = ['quality', 'dubbed', 'burnedIn', 'fewSeeders', 'tooBig'];

export interface RankingContext {
  /** Null for movies. */
  season: number | null;
  episodes: ArrEpisode[];
  originalEnglish: boolean;
  /** Null when the disk cannot be read. */
  freeGB: number | null;
  minSeeders: number;
}

export interface RankedRelease extends Release {
  /** What will be downloaded, which is less than the whole release when it has several seasons. */
  needsGB: number;
  problems: ReleaseProblem[];
}

export interface Ranking {
  /** Best first. */
  releases: RankedRelease[];
  recommendedId: string | null;
}

export function rankReleases(releases: Release[], context: RankingContext): Ranking {
  const ranked = releases
    .map((release) => describe(release, context))
    .sort((a, b) => compareReleases(a, b, context));
  return { releases: ranked, recommendedId: ranked.find(isAutomatic)?.id ?? null };
}

export function isAutomatic(release: RankedRelease): boolean {
  return !release.problems.some(isBlocking);
}

function isBlocking(problem: ReleaseProblem): boolean {
  return BLOCKING.includes(problem);
}

function describe(release: Release, context: RankingContext): RankedRelease {
  const needsGB = shareOfSeason(release, context);
  const problems: ReleaseProblem[] = [];
  if (release.resolution !== 1080) problems.push('quality');
  if (release.audio === 'dubbed') problems.push('dubbed');
  if (release.burnedIn) problems.push('burnedIn');
  if (!context.originalEnglish) {
    if (release.subtitles === 'unknown') problems.push('unknownSubtitles');
    else if (release.subtitles !== 'english') problems.push('noEnglishSubtitles');
  }
  if (release.seeders < context.minSeeders) problems.push('fewSeeders');
  if (context.freeGB !== null && needsGB + DISK_RESERVE_GB > context.freeGB) problems.push('tooBig');
  if (release.seasons.length > 1) problems.push('moreThanSeason');
  if (!release.confirmed) problems.push('unconfirmed');
  return { ...release, needsGB, problems };
}

/** Only the files of the chosen season are downloaded. */
function shareOfSeason({ sizeGB, seasons }: Release, { season, episodes }: RankingContext): number {
  if (season === null || seasons.length < 2) return sizeGB;
  const count = (wanted: number[]) => episodes.filter((e) => wanted.includes(e.seasonNumber)).length;
  const total = count(seasons);
  return total > 0 ? Number(((sizeGB * count([season])) / total).toFixed(2)) : sizeGB;
}

/** Huge files such as remuxes are rarely what anyone wants, so they never win by default. */
function isOversized(r: RankedRelease, { season, episodes }: RankingContext): boolean {
  if (season === null) return r.needsGB > MAX_MOVIE_GB;
  const count = r.episodes?.length ?? episodes.filter((e) => e.seasonNumber === season).length;
  return r.needsGB / Math.max(1, count) > MAX_EPISODE_GB;
}

/** Inside the hard rules, the most seeded release wins. The rest only breaks ties. */
function compareReleases(a: RankedRelease, b: RankedRelease, context: RankingContext): number {
  const keys = (r: RankedRelease) => [
    r.problems.includes('quality') || r.problems.includes('dubbed') ? 0 : 1,
    r.burnedIn ? 0 : 1,
    context.originalEnglish ? 0 : { english: 3, unknown: 2, none: 1, other: 1 }[r.subtitles],
    r.episodes === null ? 1 : 0,
    r.problems.includes('fewSeeders') ? 0 : 1,
    r.score > UNWANTED_SCORE ? 1 : 0,
    isOversized(r, context) ? 0 : 1,
    r.seeders,
    r.score,
    { 'Blu-ray': 3, Web: 2, TV: 1, DVD: 0 }[r.source ?? 'TV'],
    r.confirmed ? 1 : 0,
    r.resolution ?? 0,
  ];
  const [left, right] = [keys(a), keys(b)];
  const i = left.findIndex((value, at) => value !== right[at]);
  return i === -1 ? a.sizeGB - b.sizeGB : right[i] - left[i];
}

/** Short reasons in plain words: "1080p, English subtitles, 61 seeders". */
export function explainChoice(release: RankedRelease, originalEnglish: boolean): string {
  const subtitles = {
    english: 'English subtitles',
    unknown: 'subtitles not known',
    none: 'no subtitles',
    other: 'no English subtitles',
  }[release.subtitles];
  return [
    release.resolution && `${release.resolution}p`,
    release.source,
    release.audio === 'dual' ? 'original audio and a dub' : 'original audio',
    !originalEnglish && subtitles,
    `${release.seeders} ${release.seeders === 1 ? 'seeder' : 'seeders'}`,
  ]
    .filter(Boolean)
    .join(', ');
}

export function formatGB(value: number): string {
  return `${value < 10 ? value.toFixed(1) : Math.round(value)} GB`;
}
