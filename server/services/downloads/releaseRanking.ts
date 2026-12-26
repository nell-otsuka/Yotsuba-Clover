import { ArrEpisode } from './arrTitles.js';
import { listAiredSeasons, Release, SeasonChoice } from './releaseReader.js';

/** Space that has to stay free after a download. */
export const DISK_RESERVE_GB = 2;

export type ReleaseProblem =
  | 'quality'
  | 'dubbed'
  | 'burnedIn'
  | 'noSubtitles'
  | 'unknownSubtitles'
  | 'fewSeeders'
  | 'tooBig'
  | 'moreThanSeason'
  | 'unconfirmed';

/** With one of these, a release is never the Best choice. */
const BLOCKING: ReleaseProblem[] = ['quality', 'dubbed', 'burnedIn', 'fewSeeders', 'tooBig'];

export interface RankingContext {
  season: SeasonChoice;
  episodes: ArrEpisode[];
  /** The original language is the chosen subtitle language, so nobody needs subtitles. */
  inOwnLanguage: boolean;
  /** The resolution the Best release must have. */
  quality: number;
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
  /** Releases fit to be the Best choice, best first. */
  choiceIds: string[];
  /** Releases that would be fit too, if there was enough free space. */
  needSpaceIds: string[];
}

export function rankReleases(releases: Release[], context: RankingContext): Ranking {
  const ranked = releases
    .map((release) => describe(release, context))
    .sort((a, b) => compareReleases(a, b, context));
  return {
    releases: ranked,
    choiceIds: ranked.filter(canRecommend).map((r) => r.id),
    needSpaceIds: ranked.filter(needsSpaceOnly).map((r) => r.id),
  };
}

function needsSpaceOnly({ problems }: RankedRelease): boolean {
  return problems.includes('tooBig') && problems.filter(isBlocking).length === 1;
}

function canRecommend(release: RankedRelease): boolean {
  return !release.problems.some(isBlocking);
}

function isBlocking(problem: ReleaseProblem): boolean {
  return BLOCKING.includes(problem);
}

function describe(release: Release, context: RankingContext): RankedRelease {
  const needsGB = shareOfSeason(release, context);
  const problems: ReleaseProblem[] = [];
  if (release.resolution !== context.quality) problems.push('quality');
  if (release.audio === 'dubbed') problems.push('dubbed');
  if (release.burnedIn) problems.push('burnedIn');
  if (!context.inOwnLanguage) {
    if (release.subtitles === 'unknown') problems.push('unknownSubtitles');
    else if (release.subtitles !== 'wanted') problems.push('noSubtitles');
  }
  if (release.seeders < context.minSeeders) problems.push('fewSeeders');
  if (context.freeGB !== null && needsGB + DISK_RESERVE_GB > context.freeGB) problems.push('tooBig');
  if (context.season !== 'all' && release.seasons.length > 1) problems.push('moreThanSeason');
  if (!release.confirmed) problems.push('unconfirmed');
  return { ...release, needsGB, problems };
}

/** Only the files of the chosen seasons, or the one special, are downloaded. */
function shareOfSeason(
  { sizeGB, seasons, packSize }: Release,
  { season, episodes }: RankingContext
): number {
  if (packSize) return Number((sizeGB / packSize).toFixed(2));
  if (season === null || seasons.length < 2) return sizeGB;
  const count = (wanted: number[]) => episodes.filter((e) => wanted.includes(e.seasonNumber)).length;
  const total = count(seasons);
  const chosen = season === 'all' ? listAiredSeasons(episodes) : [season];
  return total > 0 ? Number(((sizeGB * count(chosen)) / total).toFixed(2)) : sizeGB;
}

/** Inside the hard rules, the most seeded release wins. Source and size only break ties. */
function compareReleases(a: RankedRelease, b: RankedRelease, context: RankingContext): number {
  const keys = (r: RankedRelease) => [
    r.problems.includes('quality') || r.problems.includes('dubbed') ? 0 : 1,
    r.burnedIn ? 0 : 1,
    context.inOwnLanguage ? 0 : { wanted: 3, unknown: 2, none: 1, other: 1 }[r.subtitles],
    r.episodes === null ? 1 : 0,
    r.problems.includes('fewSeeders') ? 0 : 1,
    r.seeders,
    r.source ? { 'Blu-ray': 4, Web: 3, TV: 2, DVD: 1 }[r.source] : 0,
    r.confirmed ? 1 : 0,
    r.resolution ?? 0,
  ];
  const [left, right] = [keys(a), keys(b)];
  const i = left.findIndex((value, at) => value !== right[at]);
  return i === -1 ? a.sizeGB - b.sizeGB : right[i] - left[i];
}

export function formatGB(value: number): string {
  return `${value < 10 ? value.toFixed(1) : Math.round(value)} GB`;
}
