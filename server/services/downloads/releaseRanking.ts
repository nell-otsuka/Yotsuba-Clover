import type { ArrEpisode } from './arrTitles.js';
import { hasAired, Release, SeasonChoice } from './releaseReader.js';

/** Space that has to stay free after a download. */
export const DISK_RESERVE_GB = 2;

export type ReleaseProblem =
  | 'quality'
  | 'dubbed'
  | 'burnedIn'
  | 'noSubtitles'
  | 'unknownSubtitles'
  | 'fewSeeders'
  | 'moreThanSeason'
  | 'unconfirmed';

export interface RankingContext {
  season: SeasonChoice;
  episodes: ArrEpisode[];
  /** The original language is the chosen subtitle language, so nobody needs subtitles. */
  inOwnLanguage: boolean;
  /** The resolution the Best release must have. */
  quality: number;
  minSeeders: number;
}

export interface RankedRelease extends Release {
  /** About how many episodes there are, to tell how big a part of them is. */
  videoCount: number;
  problems: ReleaseProblem[];
}

/** Best first. */
export function rankReleases(releases: Release[], context: RankingContext): RankedRelease[] {
  return releases
    .map((release) => describe(release, context))
    .sort((a, b) => compareReleases(a, b, context));
}

function describe(release: Release, context: RankingContext): RankedRelease {
  const problems: ReleaseProblem[] = [];
  if (release.resolution !== context.quality) problems.push('quality');
  if (release.audio === 'dubbed') problems.push('dubbed');
  if (release.burnedIn) problems.push('burnedIn');
  if (!context.inOwnLanguage) {
    if (release.subtitles === 'unknown') problems.push('unknownSubtitles');
    else if (release.subtitles !== 'wanted') problems.push('noSubtitles');
  }
  if (release.seeders < context.minSeeders) problems.push('fewSeeders');
  if (context.season !== 'all' && release.seasons.length > 1) problems.push('moreThanSeason');
  if (!release.confirmed) problems.push('unconfirmed');
  return { ...release, videoCount: countVideos(release, context), problems };
}

function countVideos(
  { seasons, episodes: held, packSize }: Release,
  { season, episodes }: RankingContext
): number {
  if (packSize) return packSize;
  if (season === null) return 1;
  if (held) return held.length;
  const inSeasons = episodes.filter((e) => seasons.includes(e.seasonNumber));
  return Math.max(1, inSeasons.filter(hasAired).length || inSeasons.length);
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
  return `${value < 10 ? Number(value.toFixed(1)) : Math.round(value)} GB`;
}
